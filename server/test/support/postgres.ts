import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { applyMigrations } from "../../src/store/migrate.js";

const TEST_DATABASE_PREFIX = "agentos_test_";
const defaultIntegrationDatabaseUrl = "postgresql://agentos:agentos@127.0.0.1:55432/agentos";

export type IsolatedIntegrationDatabase = Readonly<{
  pool: Pool;
  dispose(): Promise<void>;
}>;

export type IsolatedIntegrationDatabaseOptions = Readonly<{
  /** Migration tests may need to prove first bootstrap from a genuinely blank database. */
  migrate?: boolean;
}>;

/** Creates a local, disposable database and never returns the configured `agentos` database. */
export async function createIsolatedIntegrationDatabase(
  suite: string,
  options: IsolatedIntegrationDatabaseOptions = {},
): Promise<IsolatedIntegrationDatabase> {
  const baseDatabaseUrl = process.env.DATABASE_URL ?? defaultIntegrationDatabaseUrl;
  assertLocalIntegrationDatabaseUrl(baseDatabaseUrl);
  const databaseName = `${TEST_DATABASE_PREFIX}${normaliseSuiteName(suite)}_${randomUUID().replaceAll("-", "")}`;
  assertIsolatedFactoryDatabaseName(databaseName);

  const admin = new Pool({ connectionString: baseDatabaseUrl });
  try {
    await admin.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
  } finally {
    await admin.end();
  }

  const pool = new Pool({ connectionString: databaseUrlFor(baseDatabaseUrl, databaseName) });
  if (options.migrate !== false) {
    try {
      await applyMigrations(pool);
    } catch (error) {
      await pool.end();
      await dropIsolatedDatabase(baseDatabaseUrl, databaseName);
      throw error;
    }
  }

  return {
    pool,
    async dispose(): Promise<void> {
      await pool.end();
      await dropIsolatedDatabase(baseDatabaseUrl, databaseName);
    },
  };
}

/** Refuses a name unless it can only identify an ephemeral factory test database. */
export function assertIsolatedFactoryDatabaseName(name: string): void {
  if (!/^agentos_test_[a-z0-9_]+_[a-f0-9]{32}$/.test(name)) {
    throw new Error("refusing to reset a non-isolated test database");
  }
}

/** Keeps integration tests pinned to the local compose PostgreSQL instance. */
export function assertLocalIntegrationDatabaseUrl(value: string): void {
  const url = new URL(value);
  if (url.protocol !== "postgresql:" || !["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "55432") {
    throw new Error("integration tests require the local compose PostgreSQL database");
  }
}

export async function resetFactoryDatabase(pool: Pool): Promise<void> {
  await assertIsolatedPoolTarget(pool);
  await applyMigrations(pool);
  await pool.query(`
    TRUNCATE TABLE
      control_plane_events,
      factory_source_polls,
      shadow_decisions,
      shadow_evaluations,
      admission_snapshots,
      eligibility_episodes,
      linear_issue_observations
  `);
  await pool.query("UPDATE control_plane_event_cursor_metadata SET next_sequence = 1 WHERE singleton = true");
}

async function assertIsolatedPoolTarget(pool: Pool): Promise<void> {
  const result = await pool.query<{ database_name: string }>("SELECT current_database() AS database_name");
  const databaseName = result.rows[0]?.database_name;
  if (databaseName === undefined) throw new Error("database did not report its name");
  assertIsolatedFactoryDatabaseName(databaseName);
}

function normaliseSuiteName(value: string): string {
  const normalised = value.toLowerCase().replaceAll(/[^a-z0-9]+/g, "_").replaceAll(/^_+|_+$/g, "");
  if (normalised.length === 0) throw new Error("test suite name must contain letters or numbers");
  // PostgreSQL identifiers are limited to 63 bytes. The fixed prefix, a
  // 16-character suite label, separator, and 32-character UUID fit exactly.
  return normalised.slice(0, 16);
}

function databaseUrlFor(baseDatabaseUrl: string, databaseName: string): string {
  assertIsolatedFactoryDatabaseName(databaseName);
  const url = new URL(baseDatabaseUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

async function dropIsolatedDatabase(baseDatabaseUrl: string, databaseName: string): Promise<void> {
  assertIsolatedFactoryDatabaseName(databaseName);
  const admin = new Pool({ connectionString: baseDatabaseUrl });
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(databaseName)}`);
  } finally {
    await admin.end();
  }
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll("\"", "\"\"")}"`;
}
