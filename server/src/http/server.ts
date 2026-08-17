import { Pool } from "pg";
import { createApp } from "./app.js";
import { loadConfig } from "../config.js";
import { PostgresFactoryStore } from "../store/postgres-factory-store.js";
import { isoTimestamp } from "../domain/ids.js";

const config = loadConfig(process.env);
const pool = new Pool({ connectionString: config.databaseUrl });
const app = createApp({
  store: new PostgresFactoryStore(pool),
  now: () => isoTimestamp(new Date().toISOString()),
  exposeControlPlane: config.exposeControlPlane,
});

const port = Number(process.env.PORT ?? 3000);
const host = config.host;

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, "shutting down");
  await app.close();
  await pool.end();
}

process.once("SIGINT", () => { void shutdown("SIGINT"); });
process.once("SIGTERM", () => { void shutdown("SIGTERM"); });

await app.listen({ port, host });
