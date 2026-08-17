import {
  parseControlPlaneSnapshot,
  type ControlPlaneSnapshotV1,
} from "@/domain/control-plane-v1";

const FIXTURE_TIME = "2026-08-17T12:00:00.000Z";
const OBSERVED_TIME = "2026-08-17T11:59:00.000Z";
const RUN_STAGES = [
  "observed", "reviewing", "queued", "preparing", "running", "validating", "remediating",
  "publishing_pr", "ready_for_human", "needs_attention", "awaiting_input", "failed", "cancelled", "lost",
] as const;

function fixtureID(value: number): string {
  return value.toString(16).padStart(64, "0");
}

function shadowTicket(id: string, number: number, stage: "shadow_would_dispatch" | "shadow_held" | "shadow_needs_attention" = "shadow_held") {
  return {
    id,
    identifier: `FIL-${642 + number}`,
    title: number === 0 ? "Shadow admission is held for human review" : `Synthetic shadow admission ${number + 1}`,
    stage,
    outcome: stage === "shadow_would_dispatch" ? "PASS" : "UNKNOWN",
    observedAt: OBSERVED_TIME,
    findings: number === 0 ? [{
      name: "Required evidence is unavailable",
      outcome: "UNKNOWN",
      code: "required_evidence_missing",
      severity: "warning",
    }] : [],
    issueIDDigest: fixtureID(500 + number),
    episodeID: number === 0 ? 7 : number + 1,
    admissionOutcome: stage === "shadow_would_dispatch" ? "PASS" : "UNKNOWN",
    evidenceDigest: fixtureID(600 + number),
  };
}

function baseSnapshot(kind: "factory_shadow_fixture" | "work_map_budget_fixture", availability: Record<string, string>) {
  return {
    schema: "agentos.control-plane",
    version: 1,
    source: { kind, scope: "filecopia", authority: "read_only" },
    availability: {
      ticketStages: "shadow_only",
      operationalRuns: availability.operationalRuns,
      attempts: availability.attempts,
      evidence: availability.evidence,
      artifacts: availability.artifacts,
      runners: availability.runners,
      humanInput: availability.humanInput,
      mutations: "disabled",
    },
    freshness: {
      generatedAt: FIXTURE_TIME,
      sourceObservedAt: OBSERVED_TIME,
      complete: true,
      reason: null,
    },
    runners: { availability: "not_observed", items: [] },
  };
}

/**
 * A visibly synthetic, FileCopia-only shadow view. It deliberately has no
 * durable task/run, attempt, evidence, artifact, runner, or human-input data.
 */
export function createShadowControlPlaneFixture(): ControlPlaneSnapshotV1 {
  const projectID = fixtureID(2);
  const ticketID = fixtureID(10);
  return parseControlPlaneSnapshot({
    ...baseSnapshot("factory_shadow_fixture", {
      operationalRuns: "not_implemented",
      attempts: "not_implemented",
      evidence: "not_implemented",
      artifacts: "not_implemented",
      runners: "not_observed",
      humanInput: "not_implemented",
    }),
    cursor: { sequence: 42, snapshotID: fixtureID(4) },
    counters: {
      shadowCandidates: 1,
      shadowHeld: 1,
      shadowNeedsAttention: 0,
      activeTasks: null,
      readyForHuman: null,
      onlineRunners: null,
    },
    tickets: [shadowTicket(ticketID, 0)],
    inboxItems: [],
    projects: [{ id: projectID, name: "FileCopia", repository: "filecopia/dms", defaultBranch: "main" }],
    workMap: {
      nodes: [
        {
          id: projectID,
          kind: "project",
          projectID,
          parentID: null,
          updatedAt: OBSERVED_TIME,
          label: "FileCopia",
          title: "FileCopia",
          details: { projectID, name: "FileCopia", repository: "filecopia/dms" },
        },
        {
          id: ticketID,
          kind: "shadow_ticket",
          projectID,
          parentID: projectID,
          updatedAt: OBSERVED_TIME,
          label: "FIL-642",
          title: "Shadow admission is held for human review",
          details: {
            ticketID,
            identifier: "FIL-642",
            stage: "shadow_held",
            outcome: "UNKNOWN",
            findings: [{
              name: "Required evidence is unavailable",
              outcome: "UNKNOWN",
              code: "required_evidence_missing",
              severity: "warning",
            }],
          },
        },
      ],
      edges: [{ id: fixtureID(3), sourceID: projectID, targetID: ticketID, relationship: "contains" }],
    },
  });
}

/**
 * Acceptance-only synthetic source data. It has exactly enough records for a
 * later renderer to prove its 250-node/500-edge projection budget.
 */
export function createWorkMapBudgetFixture(): ControlPlaneSnapshotV1 {
  const projectID = fixtureID(2);
  const tickets = Array.from({ length: 9 }, (_, index) => shadowTicket(fixtureID(10 + index), index, "shadow_would_dispatch"));
  const nodes: Array<Record<string, unknown>> = [{
    id: projectID,
    kind: "project",
    projectID,
    parentID: null,
    updatedAt: FIXTURE_TIME,
    label: "FileCopia",
    title: "FileCopia",
    details: { projectID, name: "FileCopia", repository: "filecopia/dms" },
  }];
  const edges: Array<Record<string, unknown>> = [];
  const edge = (sourceID: string, targetID: string, relationship: string) => edges.push({
    id: fixtureID(1_000 + edges.length),
    sourceID,
    targetID,
    relationship,
  });

  for (const ticket of tickets) {
    nodes.push({
      id: ticket.id,
      kind: "shadow_ticket",
      projectID,
      parentID: projectID,
      updatedAt: ticket.observedAt,
      label: ticket.identifier,
      title: ticket.title,
      details: {
        ticketID: ticket.id,
        identifier: ticket.identifier,
        stage: ticket.stage,
        outcome: ticket.outcome,
        findings: ticket.findings,
      },
    });
    edge(projectID, ticket.id, "contains");
  }

  const groups = Array.from({ length: 40 }, (_, index) => {
    const base = 100 + index * 6;
    const runID = fixtureID(base);
    const attemptID = fixtureID(base + 1);
    const gateID = fixtureID(base + 2);
    const artifactID = fixtureID(base + 3);
    const runnerID = fixtureID(base + 4);
    const inputID = fixtureID(base + 5);
    const ticket = tickets[index % tickets.length]!;
    const stage = RUN_STAGES[index % RUN_STAGES.length]!;

    nodes.push(
      { id: runID, kind: "task_run", projectID, parentID: ticket.id, updatedAt: `2026-08-${String(1 + index % 17).padStart(2, "0")}T10:00:00.000Z`, label: `Synthetic task run ${index + 1}`, details: { runID, issueIdentifier: ticket.identifier, stage, outcome: "UNKNOWN" } },
      { id: attemptID, kind: "agent_attempt", projectID, parentID: runID, updatedAt: `2026-08-${String(1 + index % 17).padStart(2, "0")}T10:01:00.000Z`, label: `Synthetic attempt ${index + 1}`, details: { attemptID, runID, stage, outcome: "UNKNOWN" } },
      { id: gateID, kind: "gate", projectID, parentID: runID, updatedAt: `2026-08-${String(1 + index % 17).padStart(2, "0")}T10:02:00.000Z`, label: `Synthetic gate ${index + 1}`, details: { gateID, runID, name: "Synthetic acceptance gate", outcome: "UNKNOWN" } },
      { id: artifactID, kind: "artifact", projectID, parentID: runID, updatedAt: `2026-08-${String(1 + index % 17).padStart(2, "0")}T10:03:00.000Z`, label: `Synthetic artifact ${index + 1}`, details: { artifactID, runID, kind: "synthetic_artifact", outcome: "UNKNOWN" } },
      { id: runnerID, kind: "runner", projectID, parentID: projectID, updatedAt: `2026-08-${String(1 + index % 17).padStart(2, "0")}T10:04:00.000Z`, label: `Synthetic runner ${index + 1}`, details: { runnerID, name: `fixture-runner-${index + 1}`, health: index % 3 === 0 ? "online" : index % 3 === 1 ? "busy" : "offline" } },
      { id: inputID, kind: "human_input", projectID, parentID: runID, updatedAt: `2026-08-${String(1 + index % 17).padStart(2, "0")}T10:05:00.000Z`, label: `Synthetic human input ${index + 1}`, details: { inputID, runID, kind: "approval", status: "open", outcome: "UNKNOWN" } },
    );

    edge(projectID, runID, "contains");
    edge(ticket.id, runID, "executes");
    edge(runID, attemptID, "delegates_to");
    edge(attemptID, runnerID, "delegates_to");
    edge(runID, gateID, "evaluates");
    edge(runID, artifactID, "produces");
    edge(runID, inputID, "waits_on");
    return { runID, gateID, artifactID, runnerID, inputID, ticketID: ticket.id };
  });

  for (const group of groups) {
    edge(group.runnerID, group.runID, "executes");
    edge(group.gateID, group.artifactID, "produces");
    edge(group.inputID, group.gateID, "hands_off_to");
    edge(group.artifactID, group.ticketID, "blocks");
    edge(group.ticketID, group.runnerID, "delegates_to");
  }
  for (const group of groups.slice(0, 11)) edge(projectID, group.artifactID, "contains");

  return parseControlPlaneSnapshot({
    ...baseSnapshot("work_map_budget_fixture", {
      operationalRuns: "fixture_only",
      attempts: "fixture_only",
      evidence: "fixture_only",
      artifacts: "fixture_only",
      runners: "fixture_only",
      humanInput: "fixture_only",
    }),
    cursor: { sequence: 500, snapshotID: fixtureID(5) },
    counters: {
      shadowCandidates: 9,
      shadowHeld: 0,
      shadowNeedsAttention: 0,
      activeTasks: null,
      readyForHuman: null,
      onlineRunners: null,
    },
    tickets,
    inboxItems: [],
    projects: [{ id: projectID, name: "FileCopia", repository: "filecopia/dms", defaultBranch: "main" }],
    workMap: { nodes, edges },
  });
}
