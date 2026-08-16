import { fileURLToPath } from "node:url";
import type { NativeConnection } from "@temporalio/worker";
import { Worker } from "@temporalio/worker";
import type { WorkerOptions } from "@temporalio/worker";
import type { ShadowEvaluationActivity } from "./activities.js";
import { ShadowConfigurationError } from "./activities.js";
import { SHADOW_EVALUATION_TASK_QUEUE } from "./shadow-evaluation.workflow.js";

export type ShadowWorkerDependencies = Readonly<{
  connection: NativeConnection;
  activities: Readonly<{
    evaluateShadowActivity: ShadowEvaluationActivity;
  }>;
}> & Pick<WorkerOptions, "shutdownForceTime">;

/**
 * Builds the provider-neutral Temporal worker. The host must inject an
 * explicit read-only activity; this foundation does not construct credentials,
 * Linear adapters, PostgreSQL pools, or admission-fact providers itself.
 */
export async function createShadowWorker(dependencies: ShadowWorkerDependencies): Promise<Worker> {
  return Worker.create({
    connection: dependencies.connection,
    taskQueue: SHADOW_EVALUATION_TASK_QUEUE,
    workflowsPath: fileURLToPath(new URL("./shadow-evaluation.workflow.ts", import.meta.url)),
    activities: dependencies.activities,
    ...(dependencies.shutdownForceTime === undefined ? {} : { shutdownForceTime: dependencies.shutdownForceTime }),
  });
}

async function main(): Promise<never> {
  throw new ShadowConfigurationError(
    "Shadow worker host composition is not configured; inject a read-only ShadowFactory activity before starting a worker.",
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    // The error contains no provider details, credentials, or source content.
    console.error(error instanceof Error ? error.message : "Shadow worker host composition is not configured.");
    process.exitCode = 1;
  });
}
