import type { FastifyInstance } from "fastify";
import type {
  AdmissionFinding,
  AdmissionSnapshot,
  ControlPlaneEvent,
  JSONValue,
  ShadowDecision,
} from "../domain/factory-records.js";
import { admissionSnapshotID, shadowDecisionID, type ISOTimestamp } from "../domain/ids.js";
import type { CanonicalRecord, FactoryStore } from "../store/factory-store.js";

const MAX_EVENTS_PER_RESPONSE = 250;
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
  issueID: string;
  identifier?: string;
  title?: string;
  episodeID: number;
  outcome: ShadowDecision["outcome"];
  action: ShadowDecision["action"];
  hypotheticalSlot: number | null;
  evidenceDigest: string;
  admissionOutcome: ShadowDecision["outcome"];
  overlapFindings: readonly SafeFinding[];
  findings: readonly SafeFinding[];
}>;

type SafeCandidate = Readonly<{
  issueID: string;
  identifier?: string;
  title?: string;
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
    const events = await readOrderedEvents(options.store, 0);
    const metadata = metadataByIssue(events);
    const snapshots = await snapshotsFromEvents(options.store, events);
    const decisions = await decisionsFromEvents(options.store, events, metadata, snapshots);
    const candidates = decisions.map((decision) => ({
      issueID: decision.issueID,
      ...(decision.identifier === undefined ? {} : { identifier: decision.identifier }),
      ...(decision.title === undefined ? {} : { title: decision.title }),
      episodeID: decision.episodeID,
      admissionOutcome: decision.admissionOutcome,
      overlapFindings: decision.overlapFindings,
      hypotheticalSlot: decision.hypotheticalSlot,
      evidenceDigest: decision.evidenceDigest,
      decisionID: decision.id,
      action: decision.action,
    }));

    const lastSequence = events.at(-1)?.sequence ?? 0;
    const response: SnapshotResponse = {
      mode: "shadow",
      authority: "read_only",
      generatedAt: now(),
      lastSequence,
      candidates,
      decisions,
      openEpisodes: (await options.store.openEpisodes()).length,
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

    const events = await readOrderedEvents(options.store, 0);
    const metadata = metadataByIssue(events);
    const snapshots = await snapshotsFromEvents(options.store, events);
    return reply.send({
      mode: "shadow",
      authority: "read_only",
      decision: safeDecision(decision, metadata.get(decision.value.issueID), snapshots.get(snapshotKey(decision.value.issueID, decision.value.episodeID))),
    });
  });

  app.get<{ Querystring: { after?: string } }>("/v1/events", async (request, reply) => {
    const parsed = parseAfter(request.query.after);
    if (parsed === null) return reply.code(400).send({ error: "after_must_be_non_negative_integer" });

    const events = await readOrderedEvents(options.store, parsed);
    const returned = events.slice(0, MAX_EVENTS_PER_RESPONSE).map(safeEvent);
    const first = returned[0]?.sequence;
    const gapDetected = first !== undefined && first > parsed + 1;
    const nextAfter = returned.at(-1)?.sequence ?? parsed;
    return reply.send({
      events: returned,
      after: parsed,
      nextAfter,
      hasMore: events.length > returned.length,
      gapDetected,
      reconnectRequired: gapDetected,
    });
  });
}

async function readOrderedEvents(store: FactoryStore, after: number): Promise<readonly ControlPlaneEvent[]> {
  const events = await store.eventsAfter(after);
  return [...events]
    .filter((event) => event.sequence > after)
    .sort((a, b) => a.sequence - b.sequence);
}

async function decisionsFromEvents(
  store: FactoryStore,
  events: readonly ControlPlaneEvent[],
  metadata: ReadonlyMap<string, IssueMetadata>,
  snapshots: ReadonlyMap<string, CanonicalRecord<AdmissionSnapshot>>,
): Promise<readonly SafeDecision[]> {
  const IDs = events
    .filter((event) => event.kind === "shadow_decision_recorded")
    .map((event) => stringField(event.payload, "decisionID"))
    .filter((id): id is string => id !== undefined);
  const uniqueIDs = [...new Set(IDs)];
  const decisions = await Promise.all(uniqueIDs.map(async (id) => {
    const canonical = await store.shadowDecision(shadowDecisionID(id));
    return canonical === null
      ? null
      : safeDecision(canonical, metadata.get(canonical.value.issueID), snapshots.get(snapshotKey(canonical.value.issueID, canonical.value.episodeID)));
  }));
  return decisions.filter((decision): decision is SafeDecision => decision !== null);
}

function safeDecision(
  canonical: CanonicalRecord<ShadowDecision>,
  metadata: IssueMetadata | undefined,
  snapshot: CanonicalRecord<AdmissionSnapshot> | undefined,
): SafeDecision {
  const decision = canonical.value;
  const findings = decision.findings.map(safeFinding);
  const admissionOutcome = snapshot === undefined
    ? decision.outcome
    : outcomeFromFindings(snapshot.value.checks);
  return {
    id: decision.id,
    issueID: decision.issueID,
    ...(metadata?.identifier === undefined ? {} : { identifier: metadata.identifier }),
    ...(metadata?.title === undefined ? {} : { title: metadata.title }),
    episodeID: decision.episodeID,
    outcome: decision.outcome,
    action: decision.action,
    hypotheticalSlot: decision.hypotheticalSlot ?? null,
    evidenceDigest: decision.evidenceDigest,
    admissionOutcome,
    overlapFindings: findings.filter((finding) => finding.name.includes("overlap") || finding.name.includes("dependency") || finding.name.includes("branch")),
    findings,
  };
}

async function snapshotsFromEvents(
  store: FactoryStore,
  events: readonly ControlPlaneEvent[],
): Promise<ReadonlyMap<string, CanonicalRecord<AdmissionSnapshot>>> {
  const IDs = events
    .filter((event) => event.kind === "admission_snapshot_recorded")
    .map((event) => stringField(event.payload, "snapshotID"))
    .filter((id): id is string => id !== undefined);
  const snapshots = await Promise.all([...new Set(IDs)].map(async (id) => {
    const snapshot = await store.admissionSnapshot(admissionSnapshotID(id));
    return snapshot === null ? null : [snapshot.value.issueID + ":" + snapshot.value.episodeID, snapshot] as const;
  }));
  return new Map(snapshots.filter((entry): entry is readonly [string, CanonicalRecord<AdmissionSnapshot>] => entry !== null));
}

function snapshotKey(issueID: string, episodeID: number): string {
  return `${issueID}:${episodeID}`;
}

function outcomeFromFindings(findings: readonly AdmissionFinding[]): AdmissionFinding["outcome"] {
  if (findings.length === 0) return "UNKNOWN";
  if (findings.some((finding) => finding.outcome === "FAIL")) return "FAIL";
  if (findings.some((finding) => finding.outcome === "UNKNOWN")) return "UNKNOWN";
  return "PASS";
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
    id: event.id,
    sequence: event.sequence,
    occurredAt: event.occurredAt,
    kind: truncate(event.kind),
    aggregateType: truncate(event.aggregateType),
    aggregateID: truncate(event.aggregateID),
    payload: safePayload(event.payload),
    payloadDigest: event.payloadDigest,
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
      result[key] = truncate(value);
    }
    else if (typeof value === "number" && Number.isSafeInteger(value)) result[key] = value;
  }
  return result;
}

type IssueMetadata = Readonly<{ identifier?: string; title?: string }>;

function metadataByIssue(events: readonly ControlPlaneEvent[]): ReadonlyMap<string, IssueMetadata> {
  const metadata = new Map<string, IssueMetadata>();
  for (const event of events) {
    const issueID = stringField(event.payload, "issueID");
    if (issueID === undefined) continue;
    const identifier = stringField(event.payload, "identifier");
    const title = stringField(event.payload, "title");
    if (identifier === undefined && title === undefined) continue;
    metadata.set(issueID, {
      ...(identifier === undefined ? {} : { identifier: truncate(identifier) }),
      ...(title === undefined ? {} : { title: truncate(title) }),
    });
  }
  return metadata;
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

function truncate(value: string): string {
  return value.length > MAX_TEXT_LENGTH ? `${value.slice(0, MAX_TEXT_LENGTH)}…` : value;
}
