import { z } from "zod";

export const CONTROL_PLANE_EVENT_PAGE_LIMIT = 250;
export const CONTROL_PLANE_SOURCE_NODE_LIMIT = 1_000;
export const CONTROL_PLANE_SOURCE_EDGE_LIMIT = 2_000;
export const CONTROL_PLANE_MAX_TEXT_LENGTH = 500;

const opaqueIdentifier = z.string().regex(/^[a-f0-9]{64}$/, "must be lowercase SHA-256 hex");
const text = z.string().min(1).max(CONTROL_PLANE_MAX_TEXT_LENGTH).refine(
  value => !/[\r\n\u0000-\u001F\u007F-\u009F]/.test(value),
  "must be single-line display text",
);
const timestamp = z.iso.datetime({ offset: true, precision: 3 }).refine(
  value => Number.isFinite(Date.parse(value)),
  "must be a valid ISO-8601 timestamp",
);
const sequence = z.number().int().safe().nonnegative();
const outcome = z.enum(["PASS", "FAIL", "UNKNOWN"]);
const runStage = z.enum([
  "observed",
  "reviewing",
  "queued",
  "preparing",
  "running",
  "validating",
  "remediating",
  "publishing_pr",
  "ready_for_human",
  "needs_attention",
  "awaiting_input",
  "failed",
  "cancelled",
  "lost",
]);
const shadowStage = z.enum(["shadow_would_dispatch", "shadow_held", "shadow_needs_attention"]);
const finding = z.object({
  name: text,
  outcome,
  summary: text.optional(),
  code: z.enum([
    "active_dependency",
    "admission_not_dispatchable",
    "branch_owner",
    "capacity_exhausted",
    "policy_evidence_unavailable",
    "predicted_path_overlap",
    "required_evidence_missing",
    "semantic_overlap",
  ]).optional(),
  severity: z.enum(["info", "warning", "error"]).optional(),
}).strict();

const projectNode = z.object({
  id: opaqueIdentifier,
  kind: z.literal("project"),
  projectID: opaqueIdentifier,
  parentID: opaqueIdentifier.nullable(),
  updatedAt: timestamp.nullable(),
  label: text.optional(),
  title: text.optional(),
  subtitle: text.optional(),
  details: z.object({
    projectID: opaqueIdentifier,
    name: text,
    repository: text,
  }).strict(),
}).strict();
const shadowTicketNode = z.object({
  id: opaqueIdentifier,
  kind: z.literal("shadow_ticket"),
  projectID: opaqueIdentifier,
  parentID: opaqueIdentifier.nullable(),
  updatedAt: timestamp.nullable(),
  label: text.optional(),
  title: text.optional(),
  subtitle: text.optional(),
  details: z.object({
    ticketID: opaqueIdentifier,
    identifier: text,
    stage: shadowStage,
    outcome,
    findings: z.array(finding).max(250),
  }).strict(),
}).strict();
const taskRunNode = z.object({
  id: opaqueIdentifier,
  kind: z.literal("task_run"),
  projectID: opaqueIdentifier,
  parentID: opaqueIdentifier.nullable(),
  updatedAt: timestamp.nullable(),
  label: text.optional(),
  title: text.optional(),
  subtitle: text.optional(),
  details: z.object({
    runID: opaqueIdentifier,
    issueIdentifier: text.optional(),
    stage: runStage,
    outcome,
  }).strict(),
}).strict();
const agentAttemptNode = z.object({
  id: opaqueIdentifier,
  kind: z.literal("agent_attempt"),
  projectID: opaqueIdentifier,
  parentID: opaqueIdentifier.nullable(),
  updatedAt: timestamp.nullable(),
  label: text.optional(),
  title: text.optional(),
  subtitle: text.optional(),
  details: z.object({
    attemptID: opaqueIdentifier,
    runID: opaqueIdentifier,
    stage: runStage,
    outcome,
  }).strict(),
}).strict();
const gateNode = z.object({
  id: opaqueIdentifier,
  kind: z.literal("gate"),
  projectID: opaqueIdentifier,
  parentID: opaqueIdentifier.nullable(),
  updatedAt: timestamp.nullable(),
  label: text.optional(),
  title: text.optional(),
  subtitle: text.optional(),
  details: z.object({
    gateID: opaqueIdentifier,
    runID: opaqueIdentifier,
    name: text,
    outcome,
  }).strict(),
}).strict();
const artifactNode = z.object({
  id: opaqueIdentifier,
  kind: z.literal("artifact"),
  projectID: opaqueIdentifier,
  parentID: opaqueIdentifier.nullable(),
  updatedAt: timestamp.nullable(),
  label: text.optional(),
  title: text.optional(),
  subtitle: text.optional(),
  details: z.object({
    artifactID: opaqueIdentifier,
    runID: opaqueIdentifier,
    kind: text,
    outcome,
  }).strict(),
}).strict();
const runnerNode = z.object({
  id: opaqueIdentifier,
  kind: z.literal("runner"),
  projectID: opaqueIdentifier,
  parentID: opaqueIdentifier.nullable(),
  updatedAt: timestamp.nullable(),
  label: text.optional(),
  title: text.optional(),
  subtitle: text.optional(),
  details: z.object({
    runnerID: opaqueIdentifier,
    name: text,
    health: z.enum(["online", "busy", "offline"]),
  }).strict(),
}).strict();
const humanInputNode = z.object({
  id: opaqueIdentifier,
  kind: z.literal("human_input"),
  projectID: opaqueIdentifier,
  parentID: opaqueIdentifier.nullable(),
  updatedAt: timestamp.nullable(),
  label: text.optional(),
  title: text.optional(),
  subtitle: text.optional(),
  details: z.object({
    inputID: opaqueIdentifier,
    runID: opaqueIdentifier,
    kind: z.enum(["approval", "question", "blocker"]),
    status: z.enum(["open", "resolved"]),
    outcome,
  }).strict(),
}).strict();

const workMapNode = z.discriminatedUnion("kind", [
  projectNode,
  shadowTicketNode,
  taskRunNode,
  agentAttemptNode,
  gateNode,
  artifactNode,
  runnerNode,
  humanInputNode,
]);

const snapshotSchema = z.object({
  schema: z.literal("agentos.control-plane"),
  version: z.literal(1),
  source: z.object({
    kind: z.enum(["factory_shadow", "factory_shadow_fixture", "work_map_budget_fixture"]),
    scope: z.literal("filecopia"),
    authority: z.literal("read_only"),
  }).strict(),
  availability: z.object({
    ticketStages: z.literal("shadow_only"),
    operationalRuns: z.enum(["not_implemented", "fixture_only"]),
    attempts: z.enum(["not_implemented", "fixture_only"]),
    evidence: z.enum(["not_implemented", "fixture_only"]),
    artifacts: z.enum(["not_implemented", "fixture_only"]),
    runners: z.enum(["not_observed", "fixture_only"]),
    humanInput: z.enum(["not_implemented", "fixture_only"]),
    mutations: z.literal("disabled"),
  }).strict(),
  freshness: z.object({
    generatedAt: timestamp,
    sourceObservedAt: timestamp.nullable(),
    complete: z.boolean(),
    reason: z.enum(["no_source_poll", "poll_incomplete", "canonical_join_incomplete"]).nullable(),
  }).strict(),
  cursor: z.object({
    sequence,
    snapshotID: opaqueIdentifier,
  }).strict(),
  counters: z.object({
    shadowCandidates: sequence.nullable(),
    shadowHeld: sequence.nullable(),
    shadowNeedsAttention: sequence.nullable(),
    activeTasks: z.null(),
    readyForHuman: z.null(),
    onlineRunners: z.null(),
  }).strict(),
  tickets: z.array(z.object({
    id: opaqueIdentifier,
    identifier: text,
    title: text,
    stage: shadowStage,
    outcome,
    observedAt: timestamp,
    findings: z.array(finding).max(250),
    issueIDDigest: opaqueIdentifier.optional(),
    episodeID: sequence.optional(),
    admissionOutcome: outcome.optional(),
    overlapFindings: z.array(finding).max(250).optional(),
    hypotheticalSlot: sequence.nullable().optional(),
    evidenceDigest: opaqueIdentifier.optional(),
    dependencies: z.array(opaqueIdentifier).max(250).optional(),
  }).strict()).max(250),
  inboxItems: z.array(z.object({
    id: opaqueIdentifier,
    ticketID: opaqueIdentifier,
    kind: z.literal("blocker"),
    title: text,
    detail: text,
    createdAt: timestamp,
    outcome: z.enum(["FAIL", "UNKNOWN"]),
  }).strict()).max(250),
  projects: z.array(z.object({
    id: opaqueIdentifier,
    name: text,
    repository: text,
    defaultBranch: text.nullable(),
  }).strict()).max(250),
  runners: z.object({
    availability: z.literal("not_observed"),
    items: z.tuple([]),
  }).strict(),
  workMap: z.object({
    nodes: z.array(workMapNode).max(CONTROL_PLANE_SOURCE_NODE_LIMIT),
    edges: z.array(z.object({
      id: opaqueIdentifier,
      sourceID: opaqueIdentifier,
      targetID: opaqueIdentifier,
      relationship: z.enum(["contains", "executes", "delegates_to", "evaluates", "produces", "blocks", "waits_on", "hands_off_to"]),
    }).strict()).max(CONTROL_PLANE_SOURCE_EDGE_LIMIT),
  }).strict(),
}).strict().superRefine((snapshot, context) => {
  const issue = (path: ReadonlyArray<string | number>, message: string) => context.addIssue({ code: "custom", path: [...path], message });
  const duplicate = (values: readonly string[]) => values.find((value, index) => values.indexOf(value) !== index);
  const nodeIDs = snapshot.workMap.nodes.map(node => node.id);
  const edgeIDs = snapshot.workMap.edges.map(edge => edge.id);
  const ticketIDs = snapshot.tickets.map(ticket => ticket.id);
  const projectIDs = snapshot.projects.map(project => project.id);

  for (const [path, values] of [
    ["tickets", ticketIDs],
    ["inboxItems", snapshot.inboxItems.map(item => item.id)],
    ["projects", projectIDs],
    ["workMap.nodes", nodeIDs],
    ["workMap.edges", edgeIDs],
  ] as const) {
    if (duplicate(values)) issue([path], "IDs must be unique within their collection");
  }

  const nonBudgetSource = snapshot.source.kind !== "work_map_budget_fixture";
  const availabilityValues = Object.entries(snapshot.availability).filter(([key]) => key !== "ticketStages" && key !== "mutations");
  if (nonBudgetSource && availabilityValues.some(([, value]) => value === "fixture_only")) {
    issue(["availability"], "fixture_only availability is reserved for work_map_budget_fixture");
  }

  const requireFixtureAvailability = (key: keyof typeof snapshot.availability, path: ReadonlyArray<string | number>) => {
    if (snapshot.availability[key] !== "fixture_only") issue(path, `${key} must be fixture_only when its node kind is present`);
  };
  const nodeIDSet = new Set(nodeIDs);
  const nodesByID = new Map(snapshot.workMap.nodes.map(node => [node.id, node]));
  const projectNodeIDs = new Set(snapshot.workMap.nodes.filter(node => node.kind === "project").map(node => node.id));
  const parentFor = (node: (typeof snapshot.workMap.nodes)[number]) => node.parentID === null ? undefined : nodesByID.get(node.parentID);
  const parentKindIs = (node: (typeof snapshot.workMap.nodes)[number], ...kinds: string[]) => {
    const parent = parentFor(node);
    return parent !== undefined && kinds.includes(parent.kind);
  };
  const owningRunID = (node: (typeof snapshot.workMap.nodes)[number]): string | null => {
    const parent = parentFor(node);
    if (parent?.kind === "task_run") return parent.details.runID;
    if (parent?.kind === "agent_attempt") return parent.details.runID;
    return null;
  };
  for (const [index, node] of snapshot.workMap.nodes.entries()) {
    if (!projectNodeIDs.has(node.projectID)) issue(["workMap", "nodes", index, "projectID"], "every node projectID must reference a project node");
    if (node.kind === "project") {
      if (node.id !== node.projectID || node.parentID !== null) issue(["workMap", "nodes", index], "project nodes must self-own and have no parent");
    } else if (node.parentID === null || !nodesByID.has(node.parentID) || nodesByID.get(node.parentID)?.projectID !== node.projectID) {
      issue(["workMap", "nodes", index, "parentID"], "nonproject nodes require an in-project parent");
    }
    switch (node.kind) {
      case "project":
        if (node.id !== node.details.projectID || !projectIDs.includes(node.details.projectID)) issue(["workMap", "nodes", index], "project node must reference an exposed project");
        break;
      case "shadow_ticket":
        if (node.id !== node.details.ticketID || !ticketIDs.includes(node.details.ticketID)) issue(["workMap", "nodes", index], "shadow ticket node must reference an exposed ticket");
        if (!parentKindIs(node, "project")) issue(["workMap", "nodes", index, "parentID"], "shadow ticket parent must be its project");
        break;
      case "task_run":
        requireFixtureAvailability("operationalRuns", ["workMap", "nodes", index]);
        if (node.id !== node.details.runID) issue(["workMap", "nodes", index], "task run node ID must equal details.runID");
        if (!parentKindIs(node, "project")) issue(["workMap", "nodes", index, "parentID"], "task run parent must be its project");
        break;
      case "agent_attempt":
        requireFixtureAvailability("attempts", ["workMap", "nodes", index]);
        if (node.id !== node.details.attemptID || node.details.runID !== owningRunID(node)) issue(["workMap", "nodes", index], "agent attempt must own the parent run ancestry");
        if (!parentKindIs(node, "task_run", "agent_attempt")) issue(["workMap", "nodes", index, "parentID"], "agent attempt parent must be a task run or agent attempt");
        break;
      case "gate":
        requireFixtureAvailability("evidence", ["workMap", "nodes", index]);
        if (node.id !== node.details.gateID || node.details.runID !== owningRunID(node)) issue(["workMap", "nodes", index], "gate must own the parent run ancestry");
        if (!parentKindIs(node, "task_run", "agent_attempt")) issue(["workMap", "nodes", index, "parentID"], "gate parent must be a task run or agent attempt");
        break;
      case "artifact":
        requireFixtureAvailability("artifacts", ["workMap", "nodes", index]);
        if (node.id !== node.details.artifactID || node.details.runID !== owningRunID(node)) issue(["workMap", "nodes", index], "artifact must own the parent run ancestry");
        if (!parentKindIs(node, "task_run", "agent_attempt")) issue(["workMap", "nodes", index, "parentID"], "artifact parent must be a task run or agent attempt");
        break;
      case "runner":
        requireFixtureAvailability("runners", ["workMap", "nodes", index]);
        if (node.id !== node.details.runnerID) issue(["workMap", "nodes", index], "runner node ID must equal details.runnerID");
        if (!parentKindIs(node, "project")) issue(["workMap", "nodes", index, "parentID"], "runner parent must be its project");
        break;
      case "human_input":
        requireFixtureAvailability("humanInput", ["workMap", "nodes", index]);
        if (node.id !== node.details.inputID || node.details.runID !== owningRunID(node)) issue(["workMap", "nodes", index], "human input must own the parent run ancestry");
        if (!parentKindIs(node, "task_run", "agent_attempt")) issue(["workMap", "nodes", index, "parentID"], "human input parent must be a task run or agent attempt");
        break;
    }
  }
  for (const node of snapshot.workMap.nodes) {
    const seen = new Set<string>(); let current = node;
    while (current.parentID !== null) {
      if (seen.has(current.id)) { issue(["workMap", "nodes"], "parent ownership cannot contain a cycle"); break; }
      seen.add(current.id);
      const parentNode = nodesByID.get(current.parentID);
      if (!parentNode) break;
      current = parentNode;
    }
  }

  for (const [index, edge] of snapshot.workMap.edges.entries()) {
    if (edge.sourceID === edge.targetID) issue(["workMap", "edges", index], "Work Map edges cannot be self-referential");
    if (!nodeIDSet.has(edge.sourceID) || !nodeIDSet.has(edge.targetID)) issue(["workMap", "edges", index], "Work Map edges cannot dangle");
  }
  for (const [index, item] of snapshot.inboxItems.entries()) {
    if (!ticketIDs.includes(item.ticketID)) issue(["inboxItems", index, "ticketID"], "blockers must reference an exposed ticket");
  }
  for (const [index, ticket] of snapshot.tickets.entries()) {
    if (duplicate(ticket.dependencies ?? [])) issue(["tickets", index, "dependencies"], "ticket dependencies must be unique");
    if ((ticket.dependencies ?? []).some(dependency => !ticketIDs.includes(dependency))) issue(["tickets", index, "dependencies"], "ticket dependencies must reference exposed tickets");
  }
});

const eventPageSchema = z.object({
  schema: z.literal("agentos.control-plane.events"),
  version: z.literal(1),
  events: z.array(z.object({
    sequence,
    occurredAt: timestamp,
    kind: z.literal("projection_invalidated"),
  }).strict()).max(CONTROL_PLANE_EVENT_PAGE_LIMIT),
  after: sequence,
  nextAfter: sequence,
  hasMore: z.boolean(),
  gapDetected: z.boolean(),
  reconnectRequired: z.boolean(),
}).strict().superRefine((page, context) => {
  const expectedGap = page.events.some((event, index) => event.sequence !== page.after + index + 1);
  if (page.gapDetected !== expectedGap) context.addIssue({ code: "custom", path: ["gapDetected"], message: "gapDetected must match event progress" });
  if (page.reconnectRequired !== page.gapDetected) context.addIssue({ code: "custom", path: ["reconnectRequired"], message: "reconnectRequired must match a detected gap" });
  const lastSequence = page.events.at(-1)?.sequence ?? page.after;
  if (page.nextAfter !== lastSequence) context.addIssue({ code: "custom", path: ["nextAfter"], message: "nextAfter must equal the last event sequence" });
  if (page.events.some((event, index) => index > 0 && event.sequence <= page.events[index - 1]!.sequence)) {
    context.addIssue({ code: "custom", path: ["events"], message: "events must be strictly ordered" });
  }
});

export type ControlPlaneSnapshotV1 = z.infer<typeof snapshotSchema>;
export type ControlPlaneEventPageV1 = z.infer<typeof eventPageSchema>;

export function parseControlPlaneSnapshot(input: unknown): ControlPlaneSnapshotV1 {
  return snapshotSchema.parse(input);
}

export function parseControlPlaneEventPage(input: unknown): ControlPlaneEventPageV1 {
  return eventPageSchema.parse(input);
}
