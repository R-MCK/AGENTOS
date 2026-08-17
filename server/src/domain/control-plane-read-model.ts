import type { EvidenceOutcome, FactoryRunState } from "./factory-records.js";

declare const opaqueSHA256IdentifierBrand: unique symbol;
declare const opaqueSHA256DigestBrand: unique symbol;

/** Transport-owned identifiers are SHA-256-shaped values, never source IDs. */
export type OpaqueIdentifierV1 = string & {
  readonly [opaqueSHA256IdentifierBrand]: "OpaqueSHA256IdentifierV1";
};

/** Transport-owned digests are SHA-256-shaped values, never arbitrary text. */
export type OpaqueDigestV1 = string & {
  readonly [opaqueSHA256DigestBrand]: "OpaqueSHA256DigestV1";
};

const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/;

function assertSHA256Hex(value: string): void {
  if (!SHA256_HEX_PATTERN.test(value)) {
    throw new Error("opaque control-plane value must be lowercase 64-character SHA-256 hex");
  }
}

/** Branding helpers keep construction at the projection boundary and fail closed. */
export function opaqueIdentifierV1(value: string): OpaqueIdentifierV1 {
  assertSHA256Hex(value);
  return value as OpaqueIdentifierV1;
}

export function opaqueDigestV1(value: string): OpaqueDigestV1 {
  assertSHA256Hex(value);
  return value as OpaqueDigestV1;
}

/** The only media type accepted by the V1 control-plane read channel. */
export const CONTROL_PLANE_MEDIA_TYPE = "application/vnd.agentos.control-plane+json;v=1" as const;
export const CONTROL_PLANE_EVENT_MEDIA_TYPE = CONTROL_PLANE_MEDIA_TYPE;

export const CONTROL_PLANE_EVENT_PAGE_LIMIT = 250 as const;
export const CONTROL_PLANE_SOURCE_NODE_LIMIT = 1_000 as const;
export const CONTROL_PLANE_SOURCE_EDGE_LIMIT = 2_000 as const;
export const CONTROL_PLANE_MAX_TEXT_LENGTH = 500 as const;
export const CONTROL_PLANE_MAX_FINDINGS = 250 as const;
export const CONTROL_PLANE_MAX_TICKETS = 250 as const;
export const CONTROL_PLANE_MAX_INBOX_ITEMS = 250 as const;
export const CONTROL_PLANE_MAX_PROJECTS = 250 as const;
export const CONTROL_PLANE_MAX_ID_LENGTH = 64 as const;

export const WORK_MAP_RENDER_BUDGET = {
  maxNodes: 250,
  maxEdges: 500,
} as const;

export const WORK_MAP_RELATIONSHIPS = [
  "contains",
  "executes",
  "delegates_to",
  "evaluates",
  "produces",
  "blocks",
  "waits_on",
  "hands_off_to",
] as const;

/** Finding codes that the canonical factory currently emits and the projector may expose. */
export const CONTROL_PLANE_FINDING_CODES = [
  "active_dependency",
  "admission_not_dispatchable",
  "branch_owner",
  "capacity_exhausted",
  "policy_evidence_unavailable",
  "predicted_path_overlap",
  "required_evidence_missing",
  "semantic_overlap",
] as const;

export type ControlPlaneFindingCode = (typeof CONTROL_PLANE_FINDING_CODES)[number];

export type ControlPlaneSourceKind =
  | "factory_shadow"
  | "factory_shadow_fixture"
  | "work_map_budget_fixture";

export type ControlPlaneAvailability = Readonly<{
  ticketStages: "shadow_only";
  operationalRuns: "not_implemented" | "fixture_only";
  attempts: "not_implemented" | "fixture_only";
  evidence: "not_implemented" | "fixture_only";
  artifacts: "not_implemented" | "fixture_only";
  runners: "not_observed" | "fixture_only";
  humanInput: "not_implemented" | "fixture_only";
  mutations: "disabled";
}>;

export type ShadowTicketStage =
  | "shadow_would_dispatch"
  | "shadow_held"
  | "shadow_needs_attention";

export type ShadowFindingV1 = Readonly<{
  name: string;
  outcome: EvidenceOutcome;
  summary?: string;
  code?: string;
  severity?: "info" | "warning" | "error";
}>;

/** A redacted, safe view of one canonical shadow decision. */
export type ShadowTicketV1 = Readonly<{
  id: OpaqueIdentifierV1;
  identifier: string;
  title: string;
  stage: ShadowTicketStage;
  outcome: EvidenceOutcome;
  observedAt: string;
  findings: readonly ShadowFindingV1[];
  issueIDDigest?: OpaqueDigestV1;
  episodeID?: number;
  admissionOutcome?: EvidenceOutcome;
  overlapFindings?: readonly ShadowFindingV1[];
  hypotheticalSlot?: number | null;
  evidenceDigest?: OpaqueDigestV1;
  dependencies?: readonly OpaqueIdentifierV1[];
}>;

/** Only findings that create a real blocker are surfaced in the inbox. */
export type ShadowBlockerV1 = Readonly<{
  id: OpaqueIdentifierV1;
  ticketID: OpaqueIdentifierV1;
  kind: "blocker";
  title: string;
  detail: string;
  createdAt: string;
  outcome: "FAIL" | "UNKNOWN";
}>;

export type ControlPlaneProjectV1 = Readonly<{
  id: OpaqueIdentifierV1;
  name: string;
  repository: string;
  /** Null until the source has explicitly observed the repository default branch. */
  defaultBranch: string | null;
}>;

export type RunnerAvailabilityV1 = Readonly<{
  availability: "not_observed";
  items: readonly [];
}>;

export type WorkMapNodeKind =
  | "project"
  | "shadow_ticket"
  | "task_run"
  | "agent_attempt"
  | "gate"
  | "artifact"
  | "runner"
  | "human_input";

type WorkMapNodeBase<K extends WorkMapNodeKind, D> = Readonly<{
  id: OpaqueIdentifierV1;
  kind: K;
  projectID: OpaqueIdentifierV1;
  parentID: OpaqueIdentifierV1 | null;
  updatedAt: string | null;
  label?: string;
  title?: string;
  subtitle?: string;
  details: D;
}>;

export type ProjectNodeV1 = WorkMapNodeBase<"project", Readonly<{
  projectID: OpaqueIdentifierV1;
  name: string;
  repository: string;
}>>;

export type ShadowTicketNodeV1 = WorkMapNodeBase<"shadow_ticket", Readonly<{
  ticketID: OpaqueIdentifierV1;
  identifier: string;
  stage: ShadowTicketStage;
  outcome: EvidenceOutcome;
  findings: readonly ShadowFindingV1[];
}>>;

export type TaskRunNodeV1 = WorkMapNodeBase<"task_run", Readonly<{
  runID: OpaqueIdentifierV1;
  issueIdentifier?: string;
  stage: FactoryRunState;
  outcome: EvidenceOutcome;
}>>;

export type AgentAttemptNodeV1 = WorkMapNodeBase<"agent_attempt", Readonly<{
  attemptID: OpaqueIdentifierV1;
  runID: OpaqueIdentifierV1;
  stage: FactoryRunState;
  outcome: EvidenceOutcome;
}>>;

export type GateNodeV1 = WorkMapNodeBase<"gate", Readonly<{
  gateID: OpaqueIdentifierV1;
  runID: OpaqueIdentifierV1;
  name: string;
  outcome: EvidenceOutcome;
}>>;

export type ArtifactNodeV1 = WorkMapNodeBase<"artifact", Readonly<{
  artifactID: OpaqueIdentifierV1;
  runID: OpaqueIdentifierV1;
  kind: string;
  outcome: EvidenceOutcome;
}>>;

export type RunnerNodeV1 = WorkMapNodeBase<"runner", Readonly<{
  runnerID: OpaqueIdentifierV1;
  name: string;
  health: "online" | "busy" | "offline";
}>>;

export type HumanInputNodeV1 = WorkMapNodeBase<"human_input", Readonly<{
  inputID: OpaqueIdentifierV1;
  runID: OpaqueIdentifierV1;
  kind: "approval" | "question" | "blocker";
  status: "open" | "resolved";
  outcome: EvidenceOutcome;
}>>;

/** Server-owned graph nodes. history_group and overflow_group are client-only. */
export type WorkMapNodeV1 =
  | ProjectNodeV1
  | ShadowTicketNodeV1
  | TaskRunNodeV1
  | AgentAttemptNodeV1
  | GateNodeV1
  | ArtifactNodeV1
  | RunnerNodeV1
  | HumanInputNodeV1;

export type WorkMapRelationship = (typeof WORK_MAP_RELATIONSHIPS)[number];

export type WorkMapEdgeV1 = Readonly<{
  id: OpaqueIdentifierV1;
  sourceID: OpaqueIdentifierV1;
  targetID: OpaqueIdentifierV1;
  relationship: WorkMapRelationship;
}>;

export type WorkMapSnapshotV1 = Readonly<{
  nodes: readonly WorkMapNodeV1[];
  edges: readonly WorkMapEdgeV1[];
}>;

export type ControlPlaneSnapshotV1 = Readonly<{
  schema: "agentos.control-plane";
  version: 1;
  source: Readonly<{
    kind: ControlPlaneSourceKind;
    scope: "filecopia";
    authority: "read_only";
  }>;
  availability: ControlPlaneAvailability;
  freshness: Readonly<{
    generatedAt: string;
    sourceObservedAt: string | null;
    complete: boolean;
    reason: null | "no_source_poll" | "poll_incomplete" | "canonical_join_incomplete";
  }>;
  cursor: Readonly<{
    sequence: number;
    snapshotID: OpaqueIdentifierV1;
  }>;
  counters: Readonly<{
    shadowCandidates: number | null;
    shadowHeld: number | null;
    shadowNeedsAttention: number | null;
    activeTasks: null;
    readyForHuman: null;
    onlineRunners: null;
  }>;
  tickets: readonly ShadowTicketV1[];
  inboxItems: readonly ShadowBlockerV1[];
  projects: readonly ControlPlaneProjectV1[];
  runners: RunnerAvailabilityV1;
  workMap: WorkMapSnapshotV1;
}>;

export type ControlPlaneEventV1 = Readonly<{
  sequence: number;
  occurredAt: string;
  kind: "projection_invalidated";
}>;

export type ControlPlaneEventPageV1 = Readonly<{
  schema: "agentos.control-plane.events";
  version: 1;
  events: readonly ControlPlaneEventV1[];
  after: number;
  nextAfter: number;
  hasMore: boolean;
  gapDetected: boolean;
  reconnectRequired: boolean;
}>;
