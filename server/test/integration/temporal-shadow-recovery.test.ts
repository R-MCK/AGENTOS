import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Context } from "@temporalio/activity";
import { Connection } from "@temporalio/client";
import type { WorkflowHandle } from "@temporalio/client";
import { NativeConnection } from "@temporalio/worker";
import { Pool } from "pg";
import { ShadowFactory, type ShadowEvaluationSummary } from "../../src/factory/shadow-factory.js";
import { admissionSnapshotID, isoTimestamp } from "../../src/domain/ids.js";
import { PostgresFactoryStore } from "../../src/store/postgres-factory-store.js";
import { createShadowWorker } from "../../src/workflows/worker.js";
import {
  SHADOW_EVALUATION_TASK_QUEUE,
  shadowEvaluationWorkflow,
  shadowEvaluationWorkflowID,
} from "../../src/workflows/shadow-evaluation.workflow.js";
import { Client } from "@temporalio/client";
import { admissionSnapshot as fixtureAdmissionSnapshot, issue } from "../support/factory-fixtures.js";
import { FakeLinearReadAdapter } from "../support/fake-linear-read-adapter.js";
import { applyMigrations } from "../../src/store/migrate.js";
import { resetFactoryDatabase } from "../support/postgres.js";

const SCHEDULED_AT = isoTimestamp("2026-08-16T09:15:00.000Z");
const TEST_DATABASE_PREFIX = "agentos_test_temporal_shadow_";
const baseDatabaseUrl = process.env.DATABASE_URL ?? "postgresql://agentos:agentos@127.0.0.1:55432/agentos";
const databaseName = `${TEST_DATABASE_PREFIX}${randomUUID().replaceAll("-", "")}`;
let pool: Pool;
let store: PostgresFactoryStore;

beforeAll(async () => {
  assertTestDatabaseName(databaseName);
  assertLocalDatabaseUrl(baseDatabaseUrl);
  const admin = new Pool({ connectionString: baseDatabaseUrl });
  try {
    await admin.query(`CREATE DATABASE ${quoteIdentifier(databaseName)}`);
  } finally {
    await admin.end();
  }
  pool = new Pool({ connectionString: databaseUrlFor(databaseName) });
  store = new PostgresFactoryStore(pool);
  await applyMigrations(pool);
});

beforeEach(async () => {
  await resetFactoryDatabase(pool);
});

afterAll(async () => {
  await pool.end();
  assertTestDatabaseName(databaseName);
  const admin = new Pool({ connectionString: baseDatabaseUrl });
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(databaseName)}`);
  } finally {
    await admin.end();
  }
});

describe("Temporal shadow evaluation recovery", () => {
  it("reconciles a replay after a worker restart without another canonical decision event", async () => {
    const connection = await Connection.connect({ address: "127.0.0.1:57233" });
    const nativeConnection = await NativeConnection.connect({ address: "127.0.0.1:57233" });
    const client = new Client({ connection });
    const factory = new ShadowFactory({
      linear: new FakeLinearReadAdapter([issue()]),
      store,
      admissionFacts: {
        async freeze(observation) {
          return fixtureAdmissionSnapshot({
            id: admissionSnapshotID(`admission:${observation.issueID}`),
            issueID: observation.issueID,
            sourceRevision: observation.sourceRevision,
          });
        },
      },
      now: () => SCHEDULED_AT,
      capacity: 3,
    });
    const firstActivityStarted = deferred<void>();
    const replayActivityStarted = deferred<void>();
    const releaseReplay = deferred<void>();
    let activityCalls = 0;
    const activities = {
      async evaluateShadowActivity(): Promise<ShadowEvaluationSummary> {
        const result = await factory.evaluateOnce();
        activityCalls += 1;
        if (activityCalls === 1) {
          firstActivityStarted.resolve();
          await Context.current().cancelled.catch(() => undefined);
          throw new Error("worker stopped after canonical reconciliation");
        }
        replayActivityStarted.resolve();
        await releaseReplay.promise;
        return result;
      },
    };
    const firstWorker = await createShadowWorker({
      connection: nativeConnection,
      activities,
      shutdownForceTime: "1 second",
    });
    const firstRun = firstWorker.run();
    let handle: WorkflowHandle<typeof shadowEvaluationWorkflow> | undefined;

    try {
      const workflowHandle = await client.workflow.start(shadowEvaluationWorkflow, {
        taskQueue: SHADOW_EVALUATION_TASK_QUEUE,
        workflowId: shadowEvaluationWorkflowID(SCHEDULED_AT),
        args: [{ scheduledAt: SCHEDULED_AT }],
      });
      handle = workflowHandle;
      await firstActivityStarted.promise;
      firstWorker.shutdown();
      await firstRun.catch(() => undefined);

      const restartedWorker = await createShadowWorker({ connection: nativeConnection, activities });
      await restartedWorker.runUntil(async () => {
        await replayActivityStarted.promise;
        releaseReplay.resolve();
        await expect(workflowHandle.result()).resolves.toMatchObject({ mode: "shadow" });
      });

      expect(activityCalls).toBe(2);
      expect((await store.eventsAfter(0)).filter((event) => event.kind === "shadow_decision_recorded")).toHaveLength(1);
    } finally {
      if (handle !== undefined) await handle.terminate("test cleanup").catch(() => undefined);
      await nativeConnection.close();
      await connection.close();
    }
  });
});

function deferred<T>(): { promise: Promise<T>; resolve(value: T | PromiseLike<T>): void } {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise; });
  return { promise, resolve };
}

function databaseUrlFor(name: string): string {
  assertTestDatabaseName(name);
  const url = new URL(baseDatabaseUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

function assertTestDatabaseName(name: string): void {
  if (!new RegExp(`^${TEST_DATABASE_PREFIX}[a-f0-9]{32}$`).test(name)) {
    throw new Error("refusing to operate on a non-test database");
  }
}

function assertLocalDatabaseUrl(value: string): void {
  const url = new URL(value);
  if (url.protocol !== "postgresql:" || !["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "55432") {
    throw new Error("temporal recovery integration tests require the local compose PostgreSQL database");
  }
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll("\"", "\"\"")}"`;
}
