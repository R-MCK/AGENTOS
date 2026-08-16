import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Client, Connection } from "@temporalio/client";
import { NativeConnection } from "@temporalio/worker";
import type { Pool } from "pg";
import { createApp } from "../../src/http/app.js";
import { episodeID, isoTimestamp, issueID, type ISOTimestamp } from "../../src/domain/ids.js";
import type { AdmissionSnapshot, LinearIssueObservation } from "../../src/domain/factory-records.js";
import { ShadowFactory } from "../../src/factory/shadow-factory.js";
import type { AdmissionFactsProvider } from "../../src/factory/admission-facts-provider.js";
import { PostgresFactoryStore } from "../../src/store/postgres-factory-store.js";
import { createShadowWorker } from "../../src/workflows/worker.js";
import {
  SHADOW_EVALUATION_TASK_QUEUE,
  shadowEvaluationWorkflow,
  shadowEvaluationWorkflowID,
} from "../../src/workflows/shadow-evaluation.workflow.js";
import { FakeLinearReadAdapter } from "../support/fake-linear-read-adapter.js";
import {
  createIsolatedIntegrationDatabase,
  resetFactoryDatabase,
  type IsolatedIntegrationDatabase,
} from "../support/postgres.js";

const OBSERVED_AT = isoTimestamp("2026-08-16T11:00:00.000Z");
let database: IsolatedIntegrationDatabase | undefined;
let pool: Pool;
let store: PostgresFactoryStore;

beforeAll(async () => {
  database = await createIsolatedIntegrationDatabase("factory_foundation_acceptance");
  pool = database.pool;
  store = new PostgresFactoryStore(pool);
});

beforeEach(async () => {
  await resetFactoryDatabase(pool);
});

afterAll(async () => {
  await database?.dispose();
});

describe("FileCopia shadow factory foundation", () => {
  it("keeps a deterministic five-candidate evaluation read-only through replay", async () => {
    // The workflow ID is derived from its scheduled instant. Keep the two
    // executions in this proof identical while avoiding collision with a
    // previous local run retained by Temporal.
    const scheduledAt = isoTimestamp(new Date().toISOString());
    const fakeLinear = new FakeLinearReadAdapter(candidates());
    const shadowFactory = new ShadowFactory({
      linear: fakeLinear,
      store,
      admissionFacts: new FixtureAdmissionFacts(scheduledAt),
      now: () => scheduledAt,
      capacity: 3,
    });
    const connection = await Connection.connect({ address: "127.0.0.1:57233" });
    const nativeConnection = await NativeConnection.connect({ address: "127.0.0.1:57233" });
    const client = new Client({ connection });
    const worker = await createShadowWorker({
      connection: nativeConnection,
      activities: { async evaluateShadowActivity() { return shadowFactory.evaluateOnce(); } },
    });

    try {
      await worker.runUntil(async () => {
        const start = {
          taskQueue: SHADOW_EVALUATION_TASK_QUEUE,
          workflowId: shadowEvaluationWorkflowID(scheduledAt),
          workflowIdReusePolicy: "ALLOW_DUPLICATE" as const,
          args: [{ scheduledAt }] as const,
        };
        await expect((await client.workflow.start(shadowEvaluationWorkflow, start)).result()).resolves.toMatchObject({
          mode: "shadow",
        });
        await expect((await client.workflow.start(shadowEvaluationWorkflow, start)).result()).resolves.toMatchObject({
          mode: "shadow",
        });
      });

      const app = createApp({ store, now: () => scheduledAt });
      try {
        const snapshot = (await app.inject({ method: "GET", url: "/v1/factory/snapshot" })).json() as {
          mode: string;
          authority: string;
          decisions: Array<{ disposition: string; admissionKeyDigest: string; identifier: string }>;
        };

        expect(snapshot.mode).toBe("shadow");
        expect(snapshot.authority).toBe("read_only");
        expect(snapshot.decisions.filter((decision) => decision.disposition === "would_dispatch")).toHaveLength(3);
        expect(snapshot.decisions.filter((decision) => decision.disposition === "held")).toHaveLength(2);
        expect(new Set(snapshot.decisions.map((decision) => decision.admissionKeyDigest)).size).toBe(5);
        expect(snapshot.decisions.every((decision) => /^[a-f0-9]{64}$/.test(decision.admissionKeyDigest))).toBe(true);
        expect(snapshot.decisions.map((decision) => decision.identifier)).not.toContain("OUT-OF-SCOPE");
        expect(fakeLinear.candidateRequests.length).toBeGreaterThanOrEqual(2);
        expect(fakeLinear.candidateRequests).toEqual(expect.arrayContaining([
          { teamID: "team-filecopia", projectID: "project-filecopia" },
        ]));
        expect(fakeLinear.candidateRequests.every((request) => (
          request.teamID === "team-filecopia" && request.projectID === "project-filecopia"
        ))).toBe(true);
        expect("execute" in fakeLinear).toBe(false);
        expect("github" in shadowFactory).toBe(false);
        expect("runner" in shadowFactory).toBe(false);
        expect(await store.openEpisodeCount()).toBe(5);
        expect((await store.eventsAfter(0)).filter((event) => event.kind === "shadow_decision_recorded")).toHaveLength(5);
        expect(JSON.stringify(await store.eventsAfter(0))).not.toContain("issue-out-of-scope");
      } finally {
        await app.close();
      }
    } finally {
      await nativeConnection.close();
      await connection.close();
    }
  });
});

function candidates(): readonly LinearIssueObservation[] {
  return [
    candidate("issue-safe-1", "FIL-101", 1),
    candidate("issue-safe-2", "FIL-102", 2),
    candidate("issue-safe-3", "FIL-103", 3),
    candidate("issue-dependency", "FIL-104", 4),
    candidate("issue-unknown", "FIL-105", 5),
    {
      ...candidate("issue-out-of-scope", "OUT-OF-SCOPE", 0),
      teamID: "team-not-filecopia",
    },
  ];
}

function candidate(id: string, identifier: string, priority: number): LinearIssueObservation {
  return {
    issueID: issueID(id),
    identifier,
    title: `Fixed ${identifier} candidate`,
    teamID: "team-filecopia",
    projectID: "project-filecopia",
    labels: ["triaged"],
    assigneeID: null,
    statusType: "started",
    priority,
    sourceRevision: `revision-${identifier}`,
    observedAt: OBSERVED_AT,
  };
}

class FixtureAdmissionFacts implements AdmissionFactsProvider {
  constructor(private readonly frozenAt: ISOTimestamp) {}

  async freeze(candidate: LinearIssueObservation): Promise<AdmissionSnapshot> {
    return {
      id: `fixture:${candidate.issueID}` as AdmissionSnapshot["id"],
      issueID: candidate.issueID,
      episodeID: episodeID(1),
      frozenAt: this.frozenAt,
      sourceRevision: candidate.sourceRevision,
      sourceDigest: `source:${candidate.sourceRevision}`,
      repository: "filecopia/dms",
      baseSHA: "fixed-base-sha",
      policyDigest: "fixed-policy-v1",
      checks: candidate.issueID === issueID("issue-unknown")
        ? [{ name: "policy", outcome: "UNKNOWN", code: "policy_evidence_unavailable" }]
        : [{ name: "policy", outcome: "PASS" }],
      dependencies: candidate.issueID === issueID("issue-dependency") ? [issueID("issue-safe-1")] : [],
      predictedChangedFiles: [],
    };
  }
}
