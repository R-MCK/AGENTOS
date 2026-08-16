import { ApplicationFailure } from "@temporalio/common";
import { ShadowPollInProgressError, type ShadowEvaluationSummary } from "../factory/shadow-factory.js";

export type ShadowEvaluationActivity = () => Promise<ShadowEvaluationSummary>;

export type ShadowEvaluationActivityDependencies = Readonly<{
  shadowFactory: Readonly<{
    evaluateOnce(): Promise<ShadowEvaluationSummary>;
  }>;
}>;

/** A configuration defect: retrying cannot make an absent or invalid host binding safe. */
export class ShadowConfigurationError extends Error {
  override readonly name = "ShadowConfigurationError";
}

/** A policy stop: it must remain held for human/configuration remediation. */
export class ShadowPolicyError extends Error {
  override readonly name = "ShadowPolicyError";
}

/**
 * The activity is the explicit I/O boundary. ShadowFactory reconciles Linear
 * observations and canonical PostgreSQL records; its stable store identities
 * make a replayed Temporal activity safe to repeat.
 */
export function createEvaluateShadowActivity(
  dependencies: ShadowEvaluationActivityDependencies,
): ShadowEvaluationActivity {
  return async function evaluateShadowActivity(): Promise<ShadowEvaluationSummary> {
    try {
      return await dependencies.shadowFactory.evaluateOnce();
    } catch (error) {
      if (
        error instanceof ShadowConfigurationError
        || error instanceof ShadowPolicyError
        || error instanceof ShadowPollInProgressError
      ) {
        throw ApplicationFailure.nonRetryable(error.message, error.name);
      }
      throw error;
    }
  };
}
