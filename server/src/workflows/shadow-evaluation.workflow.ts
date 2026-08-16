import { ApplicationFailure, proxyActivities, workflowInfo } from "@temporalio/workflow";
import type { ShadowEvaluationSummary } from "../factory/shadow-factory.js";

export const SHADOW_EVALUATION_TASK_QUEUE = "agentos-filecopia-shadow-v1";

type ShadowEvaluationActivities = Readonly<{
  evaluateShadowActivity(scheduledAt?: string): Promise<ShadowEvaluationSummary>;
}>;

const evaluate = proxyActivities<ShadowEvaluationActivities>({
  startToCloseTimeout: "5 minutes",
  retry: {
    maximumAttempts: 3,
    nonRetryableErrorTypes: ["ShadowConfigurationError", "ShadowPolicyError", "ShadowPollInProgressError"],
  },
});

export type ShadowWorkflowInput = Readonly<{
  scheduledAt: string;
}>;

export type ShadowWorkflowResult = ShadowEvaluationSummary;

/** Stable, caller-owned identity for one manually-started shadow evaluation. */
export function shadowEvaluationWorkflowID(scheduledAt: string): `filecopia-shadow:${string}` {
  if (!isCanonicalScheduledAt(scheduledAt)) throw new Error("scheduledAt must be a canonical UTC ISO timestamp");
  return `filecopia-shadow:${scheduledAt}`;
}

/**
 * Durable orchestration only. All I/O, canonical reconciliation, and policy
 * interpretation stay in the activity boundary so workflow replay is pure.
 */
export async function shadowEvaluationWorkflow(input: ShadowWorkflowInput): Promise<ShadowWorkflowResult> {
  const expectedWorkflowID = shadowEvaluationWorkflowID(input.scheduledAt);
  if (workflowInfo().workflowId !== expectedWorkflowID) {
    throw ApplicationFailure.nonRetryable(
      "shadow workflow ID does not match its scheduled instant",
      "ShadowConfigurationError",
    );
  }
  return evaluate.evaluateShadowActivity(input.scheduledAt);
}

function isCanonicalScheduledAt(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}
