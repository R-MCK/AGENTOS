import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Context } from "@temporalio/activity";
import { Connection } from "@temporalio/client";
import type { WorkflowHandle } from "@temporalio/client";
import { NativeConnection } from "@temporalio/worker";
import type { Pool } from "pg";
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
import {
  createIsolatedIntegrationDatabase,
  resetFactoryDatabase,
  type IsolatedIntegrationDatabase,
} from "../support/postgres.js";

const SCHEDULED_AT = isoTimestamp("2026-08-16T09:15:00.000Z");
let database: IsolatedIntegrationDatabase;
let pool: Pool;
let store: PostgresFactoryStore;

beforeAll(async () => {
  database = await createIsolatedIntegrationDatabase("temporal_shadow_recovery");
  pool = database.pool;
  store = new PostgresFactoryStore(pool);
});

beforeEach(async () => {
  await resetFactoryDatabase(pool);
});

afterAll(async () => {
  await database.dispose();
});

describe("Temporal shadow evaluation recovery", () => {
  it("replays an empty complete poll with one canonical evaluation payload", async () => {
    const connection = await Connection.connect({ address: "127.0.0.1:57233" });
    const nativeConnection = await NativeConnection.connect({ address: "127.0.0.1:57233" });
    const client = new Client({ connection });
    let clock = SCHEDULED_AT;
    const factory = new ShadowFactory({
      linear: new FakeLinearReadAdapter([]),
      store,
      admissionFacts: {
        async freeze() {
          throw new Error("empty poll must not freeze admission facts");
        },
      },
      now: () => clock,
      capacity: 3,
    });
    const firstActivityStarted = deferred<void>();
    const replayActivityStarted = deferred<void>();
    const releaseReplay = deferred<void>();
    let activityCalls = 0;
    const activities = {
      async evaluateShadowActivity(scheduledAt: string): Promise<ShadowEvaluationSummary> {
        const result = await factory.evaluateOnce(isoTimestamp(scheduledAt));
        activityCalls += 1;
        if (activityCalls === 1) {
          firstActivityStarted.resolve();
          clock = isoTimestamp("2026-08-16T09:16:00.000Z");
          await Context.current().cancelled.catch(() => undefined);
          throw new Error("worker stopped after empty canonical reconciliation");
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
      handle = await client.workflow.start(shadowEvaluationWorkflow, {
        taskQueue: SHADOW_EVALUATION_TASK_QUEUE,
        workflowId: shadowEvaluationWorkflowID(SCHEDULED_AT),
        args: [{ scheduledAt: SCHEDULED_AT }],
      });
      await firstActivityStarted.promise;
      firstWorker.shutdown();
      await firstRun.catch(() => undefined);

      const restartedWorker = await createShadowWorker({ connection: nativeConnection, activities });
      await restartedWorker.runUntil(async () => {
        await replayActivityStarted.promise;
        releaseReplay.resolve();
        await expect(handle!.result()).resolves.toMatchObject({ evaluatedAt: SCHEDULED_AT });
      });

      const evaluations = await pool.query<{ payload: unknown; payload_digest: string }>(
        "SELECT payload, payload_digest FROM shadow_evaluations",
      );
      expect(activityCalls).toBe(2);
      expect(evaluations.rows).toHaveLength(1);
      expect(evaluations.rows[0]?.payload).toMatchObject({ evaluatedAt: SCHEDULED_AT });
      expect(evaluations.rows[0]?.payload_digest).toMatch(/^[a-f0-9]{64}$/);
      expect((await store.eventsAfter(0)).filter((event) => event.kind === "shadow_evaluation_recorded")).toHaveLength(1);
    } finally {
      if (handle !== undefined) await handle.terminate("test cleanup").catch(() => undefined);
      await nativeConnection.close();
      await connection.close();
    }
  });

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
      async evaluateShadowActivity(scheduledAt: string): Promise<ShadowEvaluationSummary> {
        const result = await factory.evaluateOnce(isoTimestamp(scheduledAt));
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
