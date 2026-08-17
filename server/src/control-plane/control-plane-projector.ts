import { canonicalEvidenceDigest } from "../domain/admission-reviewer.js";
import {
  CONTROL_PLANE_MAX_FINDINGS,
  CONTROL_PLANE_FINDING_CODES,
  CONTROL_PLANE_MAX_INBOX_ITEMS,
  CONTROL_PLANE_MAX_TEXT_LENGTH,
  CONTROL_PLANE_MAX_TICKETS,
  CONTROL_PLANE_SOURCE_EDGE_LIMIT,
  CONTROL_PLANE_SOURCE_NODE_LIMIT,
  opaqueDigestV1,
  opaqueIdentifierV1,
  type ControlPlaneProjectV1,
  type ControlPlaneSnapshotV1,
  type ShadowBlockerV1,
  type ShadowFindingV1,
  type ShadowTicketStage,
  type ShadowTicketV1,
  type WorkMapEdgeV1,
  type WorkMapNodeV1,
} from "../domain/control-plane-read-model.js";
import type { LinearIssueObservation, ShadowDecision } from "../domain/factory-records.js";
import type { ControlPlaneProjectionSource, ControlPlaneProjectionSourceRow } from "../store/factory-store.js";

const PROJECT_ID = opaqueIdentifierV1(canonicalEvidenceDigest({ kind: "project", scope: "filecopia" }));
const PROJECT: ControlPlaneProjectV1 = {
  id: PROJECT_ID,
  name: "FileCopia",
  repository: "filecopia/dms",
  // V1 does not observe repository branch configuration. Never infer it.
  defaultBranch: null,
};

const CONTROLLED_FINDING_CODES = new Set(CONTROL_PLANE_FINDING_CODES);

const UNSAFE_SECRET_PATTERN = /\b(?:api[\s_-]*key|access[\s_-]*key|client[\s_-]*secret|credential|password|passwd|private[\s_-]*key|secret|token)\s*[:=]\s*\S+|\b(?:authorization|x[\s_-]*api[\s_-]*key|api[\s_-]*key)\s*:\s*(?:bearer\s+)?\S+|\bbearer\s+[A-Za-z0-9._~+/=-]{8,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|-----BEGIN[^\r\n]*PRIVATE KEY-----|\b(?:sk|pk|ghp|github_pat|xox[baprs])_[A-Za-z0-9_-]{10,}/i;
const UNSAFE_PROMPT_PATTERN = /\b(?:assistant|system|user)\s*:|\b(?:ignore|disregard)\s+(?:all\s+)?(?:previous|prior|above)\b/i;
const UNSAFE_LOG_CONTENT_PATTERN = /\b(?:stack\s*trace|traceback|stderr|stdout|exception)\b/i;
const UNSAFE_PATH_PATTERN = /(?:^|[\\/])\.\.(?:[\\/]|$)|(?:^|[\\/])\.git(?:[\\/]|$)|(?:^|[\\/])worktrees?(?:[\\/]|$)|(?:^|[\s(])\/(?:Users|private|tmp|var|home|workspaces|opt|etc|root)(?:[\\/\s]|$)|(?:^|[\s(])\/[^\s/]+\/|(?:^|[\s(])[A-Za-z]:[\\/][^\s]+|(?:^|[\s(])\\\\[^\s]+/i;
const UNSAFE_URL_PATTERN = /\b(?:https?|ftp):\/\/|\bwww\./i;
const UNSAFE_LOG_PATTERN = /(?:^\s*(?:\d{4}-\d{2}-\d{2}T[^\s]+\s+)?(?:INFO|WARN|ERROR|DEBUG)\b|\[(?:INFO|WARN|ERROR|DEBUG)\]\s*)/i;
const UNSAFE_CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F]/;

/**
 * Converts one coherent canonical source into the read-only V1 control-plane
 * envelope. No source record is returned directly: every field below is an
 * allow-listed projection and every source identifier is hashed first.
 */
export class ControlPlaneProjector {
  static project(source: ControlPlaneProjectionSource, generatedAt: string): ControlPlaneSnapshotV1 {
    assertUniqueSourceIDs(source.rows);

    const sourceReady = source.sourcePoll !== null
      && source.completeSourcePoll !== null
      && source.completeSourcePoll.value.complete
      && source.evaluation !== null
      && projectedPollIsCoherent(source)
      && hasExpectedRows(source);

    const safeRows = sourceReady
      ? source.rows.filter(isSafeRow)
      : [];
    const orderedRows = [...safeRows].sort((a, b) => {
      const aID = ticketIdentifier(a);
      const bID = ticketIdentifier(b);
      if (aID < bID) return -1;
      if (aID > bID) return 1;
      const aTicketID = ticketID(a.decision.value);
      const bTicketID = ticketID(b.decision.value);
      return aTicketID < bTicketID ? -1 : aTicketID > bTicketID ? 1 : 0;
    });
    if (orderedRows.length > CONTROL_PLANE_MAX_TICKETS) {
      throw new Error("control-plane projection exceeds the ticket render budget");
    }

    const tickets = orderedRows.map(row => projectTicket(row, orderedRows));
    assertUniqueProjectedIDs(tickets);
    const inboxItems = tickets.flatMap(ticket => projectBlockers(ticket, orderedRows));
    if (inboxItems.length > CONTROL_PLANE_MAX_INBOX_ITEMS) {
      throw new Error("control-plane projection exceeds the inbox render budget");
    }

    const ticketNodes: WorkMapNodeV1[] = tickets.map(ticket => ({
      id: ticket.id,
      kind: "shadow_ticket",
      projectID: PROJECT.id,
      parentID: PROJECT.id,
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
    }));
    const projectNode: WorkMapNodeV1 = {
      id: PROJECT.id,
      kind: "project",
      projectID: PROJECT.id,
      parentID: null,
      updatedAt: source.sourcePoll?.value.observedAt ?? null,
      label: PROJECT.name,
      title: PROJECT.name,
      details: {
        projectID: PROJECT.id,
        name: PROJECT.name,
        repository: PROJECT.repository,
      },
    };
    const workMapEdges = [
      ...tickets.map(ticket => edge(PROJECT.id, ticket.id, "contains")),
      ...dependencyEdges(tickets),
    ];
    assertUniqueEdgeIDs(workMapEdges);
    assertEmittedGraphBounds([projectNode, ...ticketNodes], workMapEdges);

    const reason = freshnessReason(source);
    const countsAvailable = sourceReady
      && (reason === null || (source.sourcePoll?.value.complete === false && source.rows.every(isSafeRow)));
    const shadowCandidates = countsAvailable ? tickets.length : null;
    const shadowHeld = countsAvailable ? tickets.filter(ticket => ticket.stage === "shadow_held").length : null;
    const shadowNeedsAttention = countsAvailable ? tickets.filter(ticket => ticket.stage === "shadow_needs_attention").length : null;
    const snapshotID = opaqueIdentifierV1(canonicalEvidenceDigest({
      schema: "agentos.control-plane",
      version: 1,
      sourcePollDigest: source.sourcePoll?.payloadDigest ?? null,
      completeSourcePollDigest: source.completeSourcePoll?.payloadDigest ?? null,
      evaluationDigest: source.evaluation?.payloadDigest ?? null,
      orderedSafeRowDigests: orderedRows.map(row => safeRowDigest(row)),
      asOfSequence: source.asOfSequence,
    }));

    return {
      schema: "agentos.control-plane",
      version: 1,
      source: { kind: "factory_shadow", scope: "filecopia", authority: "read_only" },
      availability: {
        ticketStages: "shadow_only",
        operationalRuns: "not_implemented",
        attempts: "not_implemented",
        evidence: "not_implemented",
        artifacts: "not_implemented",
        runners: "not_observed",
        humanInput: "not_implemented",
        mutations: "disabled",
      },
      freshness: {
        generatedAt,
        sourceObservedAt: source.sourcePoll?.value.observedAt ?? null,
        complete: reason === null,
        reason,
      },
      cursor: { sequence: source.asOfSequence, snapshotID },
      counters: {
        shadowCandidates,
        shadowHeld,
        shadowNeedsAttention,
        activeTasks: null,
        readyForHuman: null,
        onlineRunners: null,
      },
      tickets,
      inboxItems,
      projects: [PROJECT],
      runners: { availability: "not_observed", items: [] },
      workMap: { nodes: [projectNode, ...ticketNodes], edges: workMapEdges },
    };
  }
}

function freshnessReason(source: ControlPlaneProjectionSource): ControlPlaneSnapshotV1["freshness"]["reason"] {
  if (source.sourcePoll === null) return "no_source_poll";
  if (!source.sourcePoll.value.complete) return "poll_incomplete";
  if (source.completeSourcePoll === null || source.evaluation === null) return "canonical_join_incomplete";
  if (!projectedPollIsCoherent(source)) return "canonical_join_incomplete";
  if (!hasExpectedRows(source)) return "canonical_join_incomplete";
  if (source.rows.some(row => !isSafeRow(row))) return "canonical_join_incomplete";
  return null;
}

function projectedPollIsCoherent(source: ControlPlaneProjectionSource): boolean {
  if (source.sourcePoll === null || source.completeSourcePoll === null || source.evaluation === null) return false;
  const latest = source.sourcePoll.value;
  const complete = source.completeSourcePoll.value;
  if (latest.complete) {
    return latest.id === complete.id
      && source.sourcePoll.payloadDigest === source.completeSourcePoll.payloadDigest
      && latest.evaluationID === source.evaluation.value.id;
  }
  return complete.evaluationID === source.evaluation.value.id;
}

function hasExpectedRows(source: ControlPlaneProjectionSource): boolean {
  if (source.evaluation === null) return false;
  const expected = source.evaluation.value.admissionSnapshotIDs;
  const expectedSet = new Set(expected);
  if (expectedSet.size !== expected.length || expectedSet.size !== source.rows.length) return false;
  const actual = new Set<string>();
  for (const row of source.rows) {
    if (row.decision.value.evaluationID !== source.evaluation.value.id) return false;
    actual.add(row.decision.value.admissionSnapshotID);
  }
  return actual.size === expectedSet.size && [...expectedSet].every(id => actual.has(id));
}

function isSafeRow(row: ControlPlaneProjectionSourceRow): boolean {
  if (row.joinFailure !== null || row.admissionSnapshot === null || row.observation === null) return false;
  const decision = row.decision.value;
  const snapshot = row.admissionSnapshot.value;
  const observation = row.observation.value;
  return decision.admissionSnapshotID === snapshot.id
    && decision.issueID === snapshot.issueID
    && decision.episodeID === snapshot.episodeID
    && snapshot.issueID === observation.issueID
    && snapshot.sourceRevision === observation.sourceRevision
    && safeObservationContent(observation)
    && safeFindingContent(decision.findings);
}

function safeObservationContent(observation: LinearIssueObservation): boolean {
  return safeDisplayText(observation.identifier)
    && (observation.title === undefined || observation.title === null || safeDisplayText(observation.title));
}

function safeFindingContent(findings: readonly ShadowDecision["findings"][number][]): boolean {
  return findings.every(finding => safeDisplayText(finding.name)
    && (finding.summary === undefined || safeDisplayText(finding.summary))
    && (finding.code === undefined || CONTROLLED_FINDING_CODES.has(finding.code as (typeof CONTROL_PLANE_FINDING_CODES)[number])));
}

function safeDisplayText(value: string): boolean {
  return value.length <= CONTROL_PLANE_MAX_TEXT_LENGTH
    && !UNSAFE_CONTROL_PATTERN.test(value)
    && !UNSAFE_SECRET_PATTERN.test(value)
    && !UNSAFE_PROMPT_PATTERN.test(value)
    && !UNSAFE_LOG_CONTENT_PATTERN.test(value)
    && !UNSAFE_PATH_PATTERN.test(value)
    && !UNSAFE_URL_PATTERN.test(value)
    && !UNSAFE_LOG_PATTERN.test(value);
}

function assertUniqueSourceIDs(rows: readonly ControlPlaneProjectionSourceRow[]): void {
  const seen = new Set<string>();
  for (const row of rows) {
    const id = row.decision.value.id;
    if (seen.has(id)) throw new Error(`duplicate control-plane source ID: ${id}`);
    seen.add(id);
  }
}

function assertEmittedGraphBounds(nodes: readonly WorkMapNodeV1[], edges: readonly WorkMapEdgeV1[]): void {
  if (nodes.length > CONTROL_PLANE_SOURCE_NODE_LIMIT) {
    throw new Error("emitted Work Map exceeds the node bound");
  }
  if (edges.length > CONTROL_PLANE_SOURCE_EDGE_LIMIT) {
    throw new Error("emitted Work Map exceeds the edge bound");
  }
  const nodesByID = new Map(nodes.map(node => [node.id, node]));
  for (const node of nodes) {
    if (node.kind === "project") {
      if (node.id !== node.projectID || node.parentID !== null) throw new Error("project ownership is invalid");
    } else if (node.parentID === null || nodesByID.get(node.parentID)?.projectID !== node.projectID) {
      throw new Error("emitted Work Map ownership is invalid");
    }
  }
}

function assertUniqueProjectedIDs(tickets: readonly ShadowTicketV1[]): void {
  const seen = new Set<string>();
  for (const ticket of tickets) {
    if (seen.has(ticket.id)) throw new Error("duplicate projected control-plane ID");
    seen.add(ticket.id);
  }
}

function assertUniqueEdgeIDs(edges: readonly WorkMapEdgeV1[]): void {
  const seen = new Set<string>();
  for (const graphEdge of edges) {
    if (seen.has(graphEdge.id)) throw new Error("duplicate projected Work Map edge ID");
    seen.add(graphEdge.id);
  }
}

function ticketIdentifier(row: ControlPlaneProjectionSourceRow): string {
  return row.observation?.value.identifier ?? row.decision.value.issueID;
}

function projectTicket(
  row: ControlPlaneProjectionSourceRow,
  allRows: readonly ControlPlaneProjectionSourceRow[],
): ShadowTicketV1 {
  const decision = row.decision.value;
  const snapshot = row.admissionSnapshot!.value;
  const observation = row.observation!.value;
  const id = opaqueIdentifierV1(canonicalEvidenceDigest({
    kind: "shadow_ticket",
    issueID: decision.issueID,
    episodeID: decision.episodeID,
  }));
  const stage = actionStage(decision.action);
  const dependencies = [...new Set(snapshot.dependencies ?? [])]
    .sort()
    .map(dependency => allRows.find(candidate => candidate.admissionSnapshot?.value.issueID === dependency))
    .filter((candidate): candidate is ControlPlaneProjectionSourceRow => candidate !== undefined && isSafeRow(candidate))
    .map(candidate => ticketID(candidate.decision.value));
  const findings = projectFindings(decision.findings);

  return {
    id,
    identifier: safeText(observation.identifier, decision.issueID),
    title: safeText(observation.title, observation.identifier),
    stage,
    outcome: decision.outcome,
    observedAt: observation.observedAt,
    findings,
    issueIDDigest: opaqueDigestV1(canonicalEvidenceDigest({ issueID: decision.issueID })),
    episodeID: decision.episodeID,
    admissionOutcome: decision.outcome,
    ...(dependencies.length > 0 ? { dependencies } : {}),
    ...(decision.hypotheticalSlot === undefined ? {} : { hypotheticalSlot: decision.hypotheticalSlot }),
    evidenceDigest: opaqueDigestV1(canonicalEvidenceDigest({ evidenceDigest: decision.evidenceDigest })),
  };
}

function projectFindings(findings: readonly ShadowDecision["findings"][number][]): readonly ShadowFindingV1[] {
  return findings.slice(0, CONTROL_PLANE_MAX_FINDINGS).map(finding => ({
    name: safeText(finding.name, "finding"),
    outcome: finding.outcome,
    ...(finding.summary === undefined ? {} : { summary: safeText(finding.summary, finding.name) }),
    ...(finding.code === undefined ? {} : { code: safeText(finding.code, "finding") }),
    ...(finding.severity === undefined ? {} : { severity: finding.severity }),
  }));
}

function projectBlockers(
  ticket: ShadowTicketV1,
  rows: readonly ControlPlaneProjectionSourceRow[],
): readonly ShadowBlockerV1[] {
  if (ticket.stage === "shadow_would_dispatch") return [];
  const row = rows.find(candidate => ticketID(candidate.decision.value) === ticket.id);
  const createdAt = row?.decision.value.createdAt ?? ticket.observedAt;
  return ticket.findings
    .filter((finding): finding is ShadowFindingV1 & { outcome: "FAIL" | "UNKNOWN" } => finding.outcome === "FAIL" || finding.outcome === "UNKNOWN")
    .map((finding, index) => ({
      id: opaqueIdentifierV1(canonicalEvidenceDigest({ kind: "blocker", ticketID: ticket.id, finding, index })),
      ticketID: ticket.id,
      kind: "blocker" as const,
      title: safeText(`${ticket.identifier}: ${finding.name}`, ticket.identifier),
      detail: safeText(finding.summary, finding.name),
      createdAt,
      outcome: finding.outcome,
    }));
}

function dependencyEdges(tickets: readonly ShadowTicketV1[]): readonly WorkMapEdgeV1[] {
  const ticketIDs = new Set(tickets.map(ticket => ticket.id));
  return tickets.flatMap(ticket => (ticket.dependencies ?? [])
    .filter(dependency => ticketIDs.has(dependency))
    .map(dependency => edge(dependency, ticket.id, "blocks")));
}

function edge(sourceID: ShadowTicketV1["id"], targetID: ShadowTicketV1["id"], relationship: "contains" | "blocks"): WorkMapEdgeV1 {
  return {
    id: opaqueIdentifierV1(canonicalEvidenceDigest({ sourceID, targetID, relationship })),
    sourceID,
    targetID,
    relationship,
  };
}

function ticketID(decision: ShadowDecision): ShadowTicketV1["id"] {
  return opaqueIdentifierV1(canonicalEvidenceDigest({
    kind: "shadow_ticket",
    issueID: decision.issueID,
    episodeID: decision.episodeID,
  }));
}

function safeRowDigest(row: ControlPlaneProjectionSourceRow): string {
  return canonicalEvidenceDigest({
    decision: row.decision.payloadDigest,
    admissionSnapshot: row.admissionSnapshot?.payloadDigest ?? null,
    observation: row.observation?.payloadDigest ?? null,
  });
}

function actionStage(action: ShadowDecision["action"]): ShadowTicketStage {
  switch (action) {
    case "would_dispatch": return "shadow_would_dispatch";
    case "hold": return "shadow_held";
    case "needs_attention": return "shadow_needs_attention";
  }
}

function safeText(value: string | null | undefined, fallback: string): string {
  const text = (value ?? fallback).replace(/\s+/g, " ").trim().slice(0, CONTROL_PLANE_MAX_TEXT_LENGTH);
  return text.length > 0 ? text : fallback.slice(0, CONTROL_PLANE_MAX_TEXT_LENGTH);
}
