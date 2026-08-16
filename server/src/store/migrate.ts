import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

const defaultMigrationsDirectory = join(dirname(fileURLToPath(import.meta.url)), "../../migrations");

export async function applyMigrations(
  pool: Pool,
  migrationsDirectory = defaultMigrationsDirectory,
): Promise<readonly string[]> {
  const migrations = (await readdir(migrationsDirectory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('agentos_factory_foundation_migration'))");
    await client.query("DROP TABLE IF EXISTS schema_migrations");
    for (const name of migrations) {
      await client.query(await readFile(join(migrationsDirectory, name), "utf8"));
    }
    await client.query("COMMIT");
    return migrations;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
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
