import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type {
  AdmissionFinding,
  AdmissionSnapshot,
  ControlPlaneEvent,
  LinearIssueObservation,
  JSONValue,
  ShadowDecision,
} from "../domain/factory-records.js";
import { evaluateAdmission } from "../domain/admission-reviewer.js";
import { admissionKey } from "../domain/factory-lifecycle.js";
import { admissionSnapshotID, issueID, shadowDecisionID, type ISOTimestamp } from "../domain/ids.js";
import {
  DEFAULT_EVENT_PAGE_SIZE,
  MAX_EVENT_PAGE_SIZE,
  type CanonicalRecord,
  type FactoryStore,
} from "../store/factory-store.js";

const MAX_TEXT_LENGTH = 500;

export type FactoryRoutesOptions = Readonly<{
  store: FactoryStore;
  now?: () => ISOTimestamp;
}>;

export type SafeFinding = Readonly<{
  name: string;
  outcome: AdmissionFinding["outcome"];
  code?: string;
  severity?: AdmissionFinding["severity"];
}>;

export type SafeDecision = Readonly<{
  id: string;
  issueIDDigest: string;
  identifier: string;
  title: string;
  episodeID: number;
  outcome: ShadowDecision["outcome"];
  action: ShadowDecision["action"];
  /** A transport-safe normalized view: all non-dispatch outcomes remain held. */
  disposition: "would_dispatch" | "held";
  /** Opaque SHA-256 representation of the stable internal admission key. */
  admissionKeyDigest: string;
  hypotheticalSlot: number | null;
  evidenceDigest: string;
  admissionOutcome: ShadowDecision["outcome"];
  overlapFindings: readonly SafeFinding[];
  findings: readonly SafeFinding[];
}>;

type SafeCandidate = Readonly<{
  issueIDDigest: string;
  identifier: string;
  title: string;
  episodeID: number;
  admissionOutcome: ShadowDecision["outcome"];
  overlapFindings: readonly SafeFinding[];
  hypotheticalSlot: number | null;
  evidenceDigest: string;
  decisionID?: string;
  action?: ShadowDecision["action"];
}>;

type SnapshotResponse = Readonly<{
  mode: "shadow";
  authority: "read_only";
  generatedAt: ISOTimestamp;
  lastSequence: number;
  candidates: readonly SafeCandidate[];
  decisions: readonly SafeDecision[];
  openEpisodes: number;
  truncated: boolean;
  incomplete: boolean;
  omittedCandidateDigests: readonly string[];
}>;

type SafeEvent = Readonly<{
  id: string;
  sequence: number;
  occurredAt: ISOTimestamp;
  kind: string;
  aggregateType: string;
  aggregateID: string;
  payload: Record<string, unknown>;
  payloadDigest: string;
}>;

export function registerFactoryRoutes(app: FastifyInstance, options: FactoryRoutesOptions): void {
  const now = options.now ?? (() => new Date().toISOString() as ISOTimestamp);

  app.get("/health", async () => ({ status: "ok", mode: "shadow", authority: "read_only" }));

  app.get("/v1/factory/snapshot", async (_request, reply) => {
    const evaluation = await options.store.latestCompleteShadowEvaluation();
    const canonicalDecisions = evaluation === null
      ? []
      : await options.store.shadowDecisionsForEvaluation(evaluation.value.id);
    const resolved = await Promise.all(canonicalDecisions.map(async (decision) => {
      const snapshot = await options.store.admissionSnapshot(admissionSnapshotID(decision.value.admissionSnapshotID));
      if (snapshot === null) return null;
      const observation = await options.store.issueObservation(issueID(snapshot.value.issueID), snapshot.value.sourceRevision);
      if (observation === null || !hasRequiredIdentity(observation.value)) return null;
      return safeDecision(decision, observation.value, snapshot);
    }));
    const decisions = resolved.filter((decision): decision is SafeDecision => decision !== null);
    const omittedCandidateIDs = canonicalDecisions
      .filter((_, index) => resolved[index] === null)
      .map((decision) => decision.value.issueID);
    const candidates = decisions.map((decision) => ({
      issueIDDigest: decision.issueIDDigest,
      identifier: decision.identifier,
      title: decision.title,
      episodeID: decision.episodeID,
      admissionOutcome: decision.admissionOutcome,
      overlapFindings: decision.overlapFindings,
      hypotheticalSlot: decision.hypotheticalSlot,
      evidenceDigest: decision.evidenceDigest,
      decisionID: decision.id,
      action: decision.action,
    }));

    const lastSequence = (await readRecentEvents(options.store, 1)).at(-1)?.sequence ?? 0;
    const response: SnapshotResponse = {
      mode: "shadow",
      authority: "read_only",
      generatedAt: now(),
      lastSequence,
      candidates,
      decisions,
      openEpisodes: await options.store.openEpisodeCount(),
      truncated: false,
      incomplete: omittedCandidateIDs.length > 0,
      omittedCandidateDigests: omittedCandidateIDs.map(opaqueDigest),
    };
    return reply.send(response);
  });

  app.get<{ Params: { id: string } }>("/v1/factory/decisions/:id", async (request, reply) => {
    let id: ReturnType<typeof shadowDecisionID>;
    try {
      id = shadowDecisionID(request.params.id);
    } catch {
      return reply.code(400).send({ error: "invalid_decision_id" });
    }

    const decision = await options.store.shadowDecision(id);
    if (decision === null) return reply.code(404).send({ error: "decision_not_found" });

    const snapshot = await options.store.admissionSnapshot(admissionSnapshotID(decision.value.admissionSnapshotID));
    if (snapshot === null) return reply.code(503).send({ error: "canonical_snapshot_unavailable", incomplete: true });
    const observation = await options.store.issueObservation(issueID(snapshot.value.issueID), snapshot.value.sourceRevision);
    if (observation === null || !hasRequiredIdentity(observation.value)) {
      return reply.code(503).send({ error: "canonical_identity_unavailable", incomplete: true });
    }
    return reply.send({
      mode: "shadow",
      authority: "read_only",
      decision: safeDecision(decision, observation.value, snapshot),
    });
  });

  app.get<{ Querystring: { after?: string; limit?: string } }>("/v1/events", async (request, reply) => {
    const parsed = parseAfter(request.query.after);
    if (parsed === null) return reply.code(400).send({ error: "after_must_be_non_negative_integer" });
    const pageSize = parsePageSize(request.query.limit);
    if (pageSize === null) return reply.code(400).send({ error: "limit_must_be_between_1_and_250" });

    const events = await readOrderedEvents(options.store, parsed, pageSize + 1);
    const hasMore = events.length > pageSize;
    const returnedEvents = events.slice(0, pageSize);
    const returned = returnedEvents.map(safeEvent);
    const gapDetected = hasSequenceGap(returnedEvents, parsed);
    const nextAfter = returned.at(-1)?.sequence ?? parsed;
    return reply.send({
      events: returned,
      after: parsed,
      nextAfter,
      hasMore,
      truncated: hasMore,
      gapDetected,
      reconnectRequired: gapDetected,
    });
  });
}

async function readOrderedEvents(store: FactoryStore, after: number, limit: number): Promise<readonly ControlPlaneEvent[]> {
  const events = await store.eventsAfter(after, limit);
  return [...events]
    .filter((event) => event.sequence > after)
    .sort((a, b) => a.sequence - b.sequence);
}

async function readRecentEvents(store: FactoryStore, limit: number): Promise<readonly ControlPlaneEvent[]> {
  const events = await store.recentEvents(limit);
  return [...events].sort((a, b) => a.sequence - b.sequence);
}

function safeDecision(
  canonical: CanonicalRecord<ShadowDecision>,
  observation: LinearIssueObservation,
  snapshot: CanonicalRecord<AdmissionSnapshot> | undefined = undefined,
): SafeDecision {
  const decision = canonical.value;
  const findings = decision.findings.map(safeFinding);
  const admissionOutcome = snapshot === undefined
    ? decision.outcome
    : evaluateAdmission(snapshot.value).outcome;
  return {
    id: truncate(decision.id),
    issueIDDigest: opaqueDigest(decision.issueID),
    identifier: truncate(observation.identifier),
    title: truncate(observation.title as string),
    episodeID: decision.episodeID,
    outcome: decision.outcome,
    action: decision.action,
    disposition: decision.action === "would_dispatch" ? "would_dispatch" : "held",
    admissionKeyDigest: opaqueDigest(admissionKey(decision.issueID, decision.episodeID)),
    hypotheticalSlot: decision.hypotheticalSlot ?? null,
    evidenceDigest: truncate(decision.evidenceDigest),
    admissionOutcome,
    overlapFindings: findings.filter((finding) => finding.name.includes("overlap") || finding.name.includes("dependency") || finding.name.includes("branch")),
    findings,
  };
}

function hasRequiredIdentity(observation: LinearIssueObservation): observation is LinearIssueObservation & { identifier: string; title: string } {
  return observation.identifier.trim().length > 0
    && typeof observation.title === "string"
    && observation.title.trim().length > 0;
}


function safeFinding(finding: AdmissionFinding): SafeFinding {
  return {
    name: truncate(finding.name),
    outcome: finding.outcome,
    ...(finding.code === undefined ? {} : { code: truncate(finding.code) }),
    ...(finding.severity === undefined ? {} : { severity: finding.severity }),
  };
}

function safeEvent(event: ControlPlaneEvent): SafeEvent {
  return {
    id: truncate(event.id),
    sequence: event.sequence,
    occurredAt: event.occurredAt,
    kind: truncate(event.kind),
    aggregateType: truncate(event.aggregateType),
    aggregateID: opaqueDigest(event.aggregateID),
    payload: safePayload(event.payload),
    payloadDigest: truncate(event.payloadDigest),
  };
}

function safePayload(payload: JSONValue): Record<string, unknown> {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return {};
  const record = payload as { readonly [key: string]: JSONValue };
  const result: Record<string, unknown> = {};
  const allowed = [
    "issueID",
    "identifier",
    "title",
    "episodeID",
    "snapshotID",
    "decisionID",
    "outcome",
    "action",
    "hypotheticalSlot",
    "evidenceDigest",
  ] as const;
  for (const key of allowed) {
    const value = record[key];
    if (typeof value === "string") {
      result[key === "issueID" ? "issueIDDigest" : key] = key === "issueID" ? opaqueDigest(value) : truncate(value);
    }
    else if (typeof value === "number" && Number.isSafeInteger(value)) result[key] = value;
  }
  return result;
}

function stringField(payload: JSONValue, key: string): string | undefined {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const value = (payload as { readonly [key: string]: JSONValue })[key];
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function parseAfter(value: string | undefined): number | null {
  if (value === undefined || value === "") return 0;
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parsePageSize(value: string | undefined): number | null {
  if (value === undefined || value === "") return DEFAULT_EVENT_PAGE_SIZE;
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= MAX_EVENT_PAGE_SIZE ? parsed : null;
}

function hasSequenceGap(events: readonly ControlPlaneEvent[], after: number): boolean {
  let expected = after + 1;
  for (const event of events) {
    if (event.sequence !== expected) return true;
    expected = event.sequence + 1;
  }
  return false;
}

function truncate(value: string): string {
  return value.length > MAX_TEXT_LENGTH ? `${value.slice(0, MAX_TEXT_LENGTH)}…` : value;
}

function opaqueDigest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
