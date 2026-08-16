import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool, type PoolClient } from "pg";

const defaultMigrationsDirectory = join(dirname(fileURLToPath(import.meta.url)), "../../migrations");

export async function applyMigrations(
  pool: Pool,
  migrationsDirectory = defaultMigrationsDirectory,
): Promise<readonly string[]> {
  const migrations = (await readdir(migrationsDirectory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const migrationSources = await Promise.all(migrations.map(async (name) => ({
    name,
    source: await readFile(join(migrationsDirectory, name), "utf8"),
  })));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('agentos_factory_foundation_migration'))");
    await client.query("CREATE SCHEMA IF NOT EXISTS agentos_factory_metadata");
    await client.query(`
      CREATE TABLE IF NOT EXISTS agentos_factory_metadata.migration_ledger (
        filename TEXT PRIMARY KEY,
        checksum CHAR(64) NOT NULL CHECK (checksum ~ '^[a-f0-9]{64}$'),
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    await assertNoUnledgeredLegacyFactorySchema(client);

    const recorded = await client.query<{ filename: string; checksum: string }>(
      "SELECT filename, checksum FROM agentos_factory_metadata.migration_ledger ORDER BY filename",
    );
    const sourceByFilename = new Map(migrationSources.map((migration) => [migration.name, migration.source]));
    for (const migration of recorded.rows) {
      const source = sourceByFilename.get(migration.filename);
      if (source === undefined) {
        throw new Error(`migration source missing for applied ${migration.filename}; restore it before migrating`);
      }
      if (migration.checksum !== migrationChecksum(source)) {
        throw new Error(`migration checksum mismatch for ${migration.filename}; restore the applied file or use an explicit reviewed backfill`);
      }
    }

    const recordedByFilename = new Map(recorded.rows.map((migration) => [migration.filename, migration.checksum]));
    const latestRecordedFilename = recorded.rows.at(-1)?.filename;
    const applied: string[] = [];
    for (const migration of migrationSources) {
      const checksum = migrationChecksum(migration.source);
      const existingChecksum = recordedByFilename.get(migration.name);
      if (existingChecksum !== undefined) {
        continue;
      }
      if (latestRecordedFilename !== undefined && migration.name < latestRecordedFilename) {
        throw new Error(`migration ${migration.name} would apply out of order after ${latestRecordedFilename}`);
      }

      await client.query(migration.source);
      await client.query(
        "INSERT INTO agentos_factory_metadata.migration_ledger (filename, checksum) VALUES ($1, $2)",
        [migration.name, checksum],
      );
      applied.push(migration.name);
    }
    await client.query("COMMIT");
    return applied;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const CANONICAL_FACTORY_TABLES = [
  "linear_issue_observations",
  "eligibility_episodes",
  "admission_snapshots",
  "shadow_decisions",
  "shadow_evaluations",
  "control_plane_events",
] as const;

async function assertNoUnledgeredLegacyFactorySchema(client: PoolClient): Promise<void> {
  const ledger = await client.query<{ count: string }>("SELECT count(*)::text AS count FROM agentos_factory_metadata.migration_ledger");
  if (ledger.rows[0]?.count !== "0") return;
  const legacy = await client.query<{ present: boolean }>(
    `SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = ANY($1::text[])
    ) AS present`,
    [CANONICAL_FACTORY_TABLES],
  );
  if (legacy.rows[0]?.present === true) {
    throw new Error("legacy factory schema has no migration ledger; stop and perform the reviewed one-time ledger backfill before migrating");
  }
}

function migrationChecksum(source: string): string {
  return createHash("sha256").update(source).digest("hex");
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL ?? "postgresql://agentos:agentos@127.0.0.1:55432/agentos";
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const applied = await applyMigrations(pool);
    console.log(applied.length === 0 ? "Database migrations are current." : `Applied migrations: ${applied.join(", ")}`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  void main();
}
