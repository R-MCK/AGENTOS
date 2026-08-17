import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { applyMigrations } from "../../src/store/migrate.js";
import { createIsolatedIntegrationDatabase } from "../support/postgres.js";

const temporaryDirectories: string[] = [];

afterAll(async () => {
  await Promise.all(temporaryDirectories.map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("durable factory migration ledger", () => {
  it("bootstraps the default migration set once from a blank guarded database", async () => {
    const blank = await createIsolatedIntegrationDatabase("migration_bootstrap", { migrate: false });
    try {
      expect(await applyMigrations(blank.pool)).toEqual([
        "001_factory_foundation.sql",
        "002_shadow_evaluations.sql",
        "003_shadow_evaluation_materialization_order.sql",
        "004_transactional_event_cursor.sql",
        "005_factory_source_polls.sql",
        "006_factory_source_poll_history.sql",
      ]);
      const ledger = await blank.pool.query<{ filename: string; has_applied_at: boolean }>(
        "SELECT filename, applied_at IS NOT NULL AS has_applied_at FROM agentos_factory_metadata.migration_ledger ORDER BY filename",
      );
      expect(ledger.rows).toHaveLength(6);
      expect(ledger.rows.every((row) => row.has_applied_at)).toBe(true);
      expect(await applyMigrations(blank.pool)).toEqual([]);
    } finally {
      await blank.dispose();
    }
  });

  it("applies ordered files once and preserves prior ledger rows", async () => {
    await withMigratedDatabase(async (pool) => {
      const migrations = await migrationDirectory({
        "100_runner_alpha.sql": "CREATE TABLE runner_alpha (id INTEGER PRIMARY KEY);",
        "200_runner_beta.sql": "CREATE TABLE runner_beta (id INTEGER PRIMARY KEY);",
      });
      const before = await pool.query<{ filename: string; checksum: string }>(
        "SELECT filename, checksum FROM agentos_factory_metadata.migration_ledger WHERE filename = '001_factory_foundation.sql'",
      );

      expect(await applyMigrations(pool, migrations)).toEqual(["100_runner_alpha.sql", "200_runner_beta.sql"]);
      expect(await applyMigrations(pool, migrations)).toEqual([]);

      const ledger = await pool.query<{ filename: string; has_applied_at: boolean }>(
        "SELECT filename, applied_at IS NOT NULL AS has_applied_at FROM agentos_factory_metadata.migration_ledger WHERE filename LIKE '%runner_%' ORDER BY filename",
      );
      const after = await pool.query<{ filename: string; checksum: string }>(
        "SELECT filename, checksum FROM agentos_factory_metadata.migration_ledger WHERE filename = '001_factory_foundation.sql'",
      );
      expect(ledger.rows).toEqual([
        { filename: "100_runner_alpha.sql", has_applied_at: true },
        { filename: "200_runner_beta.sql", has_applied_at: true },
      ]);
      expect(after.rows).toEqual(before.rows);
    });
  });

  it("rejects a changed checksum for an applied filename", async () => {
    await withMigratedDatabase(async (pool) => {
      const migrations = await migrationDirectory({ "300_runner_checksum.sql": "CREATE TABLE runner_checksum (id INTEGER PRIMARY KEY);" });
      await applyMigrations(pool, migrations);
      await writeFile(join(migrations, "300_runner_checksum.sql"), "CREATE TABLE runner_checksum (id BIGINT PRIMARY KEY);");

      await expect(applyMigrations(pool, migrations)).rejects.toThrow(/checksum/i);
    });
  });

  it("rejects a removed source file from applied migration history", async () => {
    await withMigratedDatabase(async (pool) => {
      const migrations = await migrationDirectory({ "350_runner_removed.sql": "CREATE TABLE runner_removed (id INTEGER PRIMARY KEY);" });
      await applyMigrations(pool, migrations);
      const withoutAppliedSource = await migrationDirectory({});

      await expect(applyMigrations(pool, withoutAppliedSource)).rejects.toThrow(/source missing/i);
    });
  });

  it("rejects a newly introduced migration that would apply before recorded history", async () => {
    await withMigratedDatabase(async (pool) => {
      const migrations = await migrationDirectory({ "500_runner_later.sql": "CREATE TABLE runner_later (id INTEGER PRIMARY KEY);" });
      await applyMigrations(pool, migrations);
      const outOfOrder = await migrationDirectory({
        "499_runner_earlier.sql": "CREATE TABLE runner_earlier (id INTEGER PRIMARY KEY);",
        "500_runner_later.sql": "CREATE TABLE runner_later (id INTEGER PRIMARY KEY);",
      });

      await expect(applyMigrations(pool, outOfOrder)).rejects.toThrow(/out of order/i);
    });
  });

  it("rolls back a failed file and does not ledger it", async () => {
    await withMigratedDatabase(async (pool) => {
      const migrations = await migrationDirectory({
        "400_runner_partial.sql": "CREATE TABLE runner_partial (id INTEGER PRIMARY KEY);",
        "401_runner_invalid.sql": "THIS IS NOT SQL;",
      });

      await expect(applyMigrations(pool, migrations)).rejects.toThrow();
      const table = await pool.query("SELECT to_regclass('public.runner_partial') AS relation");
      const ledger = await pool.query("SELECT filename FROM agentos_factory_metadata.migration_ledger WHERE filename LIKE '40%_runner_%'");
      expect(table.rows[0]?.relation).toBeNull();
      expect(ledger.rows).toEqual([]);
    });
  });
});

async function withMigratedDatabase(run: (pool: Pool) => Promise<void>): Promise<void> {
  const database = await createIsolatedIntegrationDatabase("migration_runner");
  try {
    await run(database.pool);
  } finally {
    await database.dispose();
  }
}

async function migrationDirectory(files: Record<string, string>): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "agentos-factory-migrations-"));
  temporaryDirectories.push(directory);
  const defaultDirectory = join(process.cwd(), "migrations");
  const defaultFiles = await Promise.all((await readdir(defaultDirectory))
    .filter((name) => name.endsWith(".sql"))
    .map(async (name) => [name, await readFile(join(defaultDirectory, name), "utf8")] as const));
  await Promise.all([...defaultFiles, ...Object.entries(files)].map(([name, sql]) => writeFile(join(directory, name), sql)));
  return directory;
}
