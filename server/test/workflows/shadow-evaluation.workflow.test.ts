import { fileURLToPath } from "node:url";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { Worker } from "@temporalio/worker";
import { afterEach, describe, expect, it } from "vitest";
import type { ShadowEvaluationSummary } from "../../src/factory/shadow-factory.js";
import { isoTimestamp } from "../../src/domain/ids.js";
import {
  ShadowConfigurationError,
  ShadowPolicyError,
  createEvaluateShadowActivity,
} from "../../src/workflows/activities.js";
import {
  SHADOW_EVALUATION_TASK_QUEUE,
  shadowEvaluationWorkflow,
  shadowEvaluationWorkflowID,
} from "../../src/workflows/shadow-evaluation.workflow.js";
import { createShadowWorker } from "../../src/workflows/worker.js";

const SCHEDULED_AT = isoTimestamp("2026-08-16T09:00:00.000Z");
const SUMMARY: ShadowEvaluationSummary = {
  mode: "shadow",
  evaluatedAt: SCHEDULED_AT,
  pollComplete: true,
  observedIssueCount: 0,
  decisions: [],
  wouldDispatch: [],
  holds: [],
  needsAttention: [],
};

let environment: TestWorkflowEnvironment | undefined;

afterEach(async () => {
  await environment?.teardown();
  environment = undefined;
});

describe("shadow evaluation workflow", () => {
  it("uses the scheduled instant as the stable workflow identity", () => {
    expect(shadowEvaluationWorkflowID(SCHEDULED_AT)).toBe("filecopia-shadow:2026-08-16T09:00:00.000Z");
    expect(() => shadowEvaluationWorkflowID("2026-08-16 09:00:00")).toThrow(/canonical UTC ISO/);
    expect(() => shadowEvaluationWorkflowID("2026-99-99T99:99:99.999Z")).toThrow(/canonical UTC ISO/);
  });

  it("passes the scheduled instant into the shadow evaluation activity", async () => {
    let receivedIdentity: string | undefined;
    const activity = createEvaluateShadowActivity({
      shadowFactory: {
        async evaluateOnce(identity) {
          receivedIdentity = identity;
          return SUMMARY;
        },
      },
    });

    await expect(activity(SCHEDULED_AT)).resolves.toEqual(SUMMARY);
    expect(receivedIdentity).toBe(SCHEDULED_AT);
  });

  it("rejects a workflow ID that does not bind the supplied scheduled instant", async () => {
    environment = await TestWorkflowEnvironment.createLocal();
    let activityCalls = 0;
    const worker = await createShadowWorker({
      connection: environment.nativeConnection,
      activities: {
        async evaluateShadowActivity() {
          activityCalls += 1;
          return SUMMARY;
        },
      },
    });

    await worker.runUntil(async () => {
      const handle = await environment!.client.workflow.start(shadowEvaluationWorkflow, {
        taskQueue: SHADOW_EVALUATION_TASK_QUEUE,
        workflowId: shadowEvaluationWorkflowID("2026-08-16T09:01:00.000Z"),
        args: [{ scheduledAt: "2026-08-16T09:02:00.000Z" }],
      });

      await expect(handle.result()).rejects.toThrow("Workflow execution failed");
      expect(activityCalls).toBe(0);
    });
  });

  it("runs one evaluation with the stable scheduled workflow identity", async () => {
    environment = await TestWorkflowEnvironment.createLocal();
    const worker = await Worker.create({
      connection: environment.nativeConnection,
      taskQueue: SHADOW_EVALUATION_TASK_QUEUE,
      workflowsPath: fileURLToPath(new URL("../../src/workflows/shadow-evaluation.workflow.ts", import.meta.url)),
      activities: { async evaluateShadowActivity() { return SUMMARY; } },
    });

    await worker.runUntil(async () => {
      const handle = await environment!.client.workflow.start(shadowEvaluationWorkflow, {
        taskQueue: SHADOW_EVALUATION_TASK_QUEUE,
        workflowId: shadowEvaluationWorkflowID(SCHEDULED_AT),
        args: [{ scheduledAt: SCHEDULED_AT }],
      });

      await expect(handle.result()).resolves.toEqual(SUMMARY);
    });
  });

  it("retries a retryable infrastructure failure at most three times", async () => {
    environment = await TestWorkflowEnvironment.createLocal();
    let attempts = 0;
    const worker = await createShadowWorker({
      connection: environment.nativeConnection,
      activities: {
        async evaluateShadowActivity() {
          attempts += 1;
          if (attempts < 3) throw new Error("transient database connection failure");
          return SUMMARY;
        },
      },
    });

    await worker.runUntil(async () => {
      const handle = await environment!.client.workflow.start(shadowEvaluationWorkflow, {
        taskQueue: SHADOW_EVALUATION_TASK_QUEUE,
        workflowId: shadowEvaluationWorkflowID("2026-08-16T09:05:00.000Z"),
        args: [{ scheduledAt: "2026-08-16T09:05:00.000Z" }],
      });

      await expect(handle.result()).resolves.toEqual(SUMMARY);
      expect(attempts).toBe(3);
    });
  });

  it("does not retry a policy stop", async () => {
    environment = await TestWorkflowEnvironment.createLocal();
    let attempts = 0;
    const activity = createEvaluateShadowActivity({
      shadowFactory: {
        async evaluateOnce() {
          attempts += 1;
          throw new ShadowPolicyError("required policy evidence is unavailable");
        },
      },
    });
    const worker = await createShadowWorker({
      connection: environment.nativeConnection,
      activities: { evaluateShadowActivity: activity },
    });

    await worker.runUntil(async () => {
      const handle = await environment!.client.workflow.start(shadowEvaluationWorkflow, {
        taskQueue: SHADOW_EVALUATION_TASK_QUEUE,
        workflowId: shadowEvaluationWorkflowID("2026-08-16T09:10:00.000Z"),
        args: [{ scheduledAt: "2026-08-16T09:10:00.000Z" }],
      });

      await expect(handle.result()).rejects.toThrow("Workflow execution failed");
      expect(attempts).toBe(1);
    });
  });

  it("does not retry a configuration stop", async () => {
    environment = await TestWorkflowEnvironment.createLocal();
    let attempts = 0;
    const activity = createEvaluateShadowActivity({
      shadowFactory: {
        async evaluateOnce() {
          attempts += 1;
          throw new ShadowConfigurationError("read-only host composition is absent");
        },
      },
    });
    const worker = await createShadowWorker({
      connection: environment.nativeConnection,
      activities: { evaluateShadowActivity: activity },
    });

    await worker.runUntil(async () => {
      const handle = await environment!.client.workflow.start(shadowEvaluationWorkflow, {
        taskQueue: SHADOW_EVALUATION_TASK_QUEUE,
        workflowId: shadowEvaluationWorkflowID("2026-08-16T09:20:00.000Z"),
        args: [{ scheduledAt: "2026-08-16T09:20:00.000Z" }],
      });

      await expect(handle.result()).rejects.toThrow("Workflow execution failed");
      expect(attempts).toBe(1);
    });
  });
});
