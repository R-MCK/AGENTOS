import { Pool } from "pg";
import { applyMigrations } from "../../src/store/migrate.js";

export function createIntegrationPool(): Pool {
  return new Pool({
    connectionString: process.env.DATABASE_URL ?? "postgresql://agentos:agentos@127.0.0.1:55432/agentos",
  });
}

export async function resetFactoryDatabase(pool: Pool): Promise<void> {
  await applyMigrations(pool);
  await pool.query(`
    TRUNCATE TABLE
      control_plane_events,
      shadow_decisions,
      admission_snapshots,
      eligibility_episodes,
      linear_issue_observations
  `);
  await pool.query("ALTER SEQUENCE control_plane_event_sequence RESTART WITH 1");
}
