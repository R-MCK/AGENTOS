import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool, type PoolClient } from "pg";

const defaultMigrationsDirectory = join(dirname(fileURLToPath(import.meta.url)), "../../migrations");

export async function applyMigrations(
  pool: Pool,
  migrationsDirectory = defaultMigrationsDirectory,
): Promise<readonly string[]> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const migrations = (await readdir(migrationsDirectory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const applied: string[] = [];

  for (const name of migrations) {
    if (await migrationApplied(pool, name)) continue;

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (await migrationApplied(client, name)) {
        await client.query("COMMIT");
        continue;
      }
      await client.query(await readFile(join(migrationsDirectory, name), "utf8"));
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
      await client.query("COMMIT");
      applied.push(name);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  return applied;
}

async function migrationApplied(client: Pool | PoolClient, name: string): Promise<boolean> {
  const result = await client.query<{ name: string }>("SELECT name FROM schema_migrations WHERE name = $1", [name]);
  return result.rowCount === 1;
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
