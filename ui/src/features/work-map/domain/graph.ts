import type { ControlPlaneSnapshotV1 } from "@/domain/control-plane-v1";

export type WorkMapSnapshot = ControlPlaneSnapshotV1["workMap"];
export type SourceWorkMapNode = WorkMapSnapshot["nodes"][number];
export type SourceWorkMapEdge = WorkMapSnapshot["edges"][number];
export type WorkMapNodeKind = SourceWorkMapNode["kind"] | "history_group" | "overflow_group";
export type WorkMapNodeStatus = "running" | "waiting" | "blocked" | "passed" | "failed" | "completed" | "unknown" | "restricted";

export type GraphNode = Readonly<{
  id: string;
  kind: WorkMapNodeKind;
  title: string;
  label: string;
  projectID: string | null;
  parentID: string | null;
  status: WorkMapNodeStatus;
  updatedAt: Date;
}>;

export type GraphEdge = Readonly<SourceWorkMapEdge>;

export type WorkMapGraph = Readonly<{
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  nodesByID: ReadonlyMap<string, GraphNode>;
  childrenByID: ReadonlyMap<string, readonly string[]>;
}>;

const compareIDs = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

const activeStages = new Set(["queued", "preparing", "running", "validating", "remediating", "publishing_pr", "ready_for_human"]);
const waitingStages = new Set(["awaiting_input"]);
const failedStages = new Set(["failed", "cancelled", "lost", "needs_attention"]);

function statusFor(node: SourceWorkMapNode): WorkMapNodeStatus {
  switch (node.kind) {
    case "project": return "unknown";
    case "shadow_ticket":
      return node.details.stage === "shadow_held" ? "restricted" : node.details.stage === "shadow_needs_attention" ? "blocked" : "unknown";
    case "task_run":
    case "agent_attempt":
      if (node.details.outcome === "PASS") return "completed";
      if (failedStages.has(node.details.stage)) return "failed";
      if (waitingStages.has(node.details.stage)) return "waiting";
      if (activeStages.has(node.details.stage)) return "running";
      return "unknown";
    case "gate":
    case "artifact":
      return node.details.outcome === "PASS" ? "passed" : node.details.outcome === "FAIL" ? "failed" : "unknown";
    case "runner": return node.details.health === "offline" ? "unknown" : "running";
    case "human_input": return node.details.status === "open" ? "waiting" : node.details.outcome === "PASS" ? "passed" : node.details.outcome === "FAIL" ? "failed" : "unknown";
  }
}

function parentIDFor(node: SourceWorkMapNode, nodes: readonly SourceWorkMapNode[], edges: readonly SourceWorkMapEdge[]): string | null {
  if (node.kind === "agent_attempt" || node.kind === "gate" || node.kind === "artifact" || node.kind === "human_input") return node.details.runID;
  if (node.kind === "task_run") return edges.find(edge => edge.targetID === node.id && edge.relationship === "executes")?.sourceID ?? null;
  if (node.kind === "shadow_ticket") return edges.find(edge => edge.targetID === node.id && edge.relationship === "contains" && nodes.some(candidate => candidate.id === edge.sourceID && candidate.kind === "project"))?.sourceID ?? null;
  return null;
}

/** Converts the closed V1 transport shape into the client-only graph vocabulary. */
export function createWorkMapGraph(snapshot: WorkMapSnapshot, now: Date): WorkMapGraph {
  const sourceIDs = new Set(snapshot.nodes.map(node => node.id));
  const edges = snapshot.edges
    .filter(edge => sourceIDs.has(edge.sourceID) && sourceIDs.has(edge.targetID))
    .slice()
    .sort((left, right) => compareIDs(left.id, right.id));
  const drafts = snapshot.nodes.map(node => ({
    id: node.id,
    kind: node.kind,
    title: node.title ?? node.label ?? node.id,
    label: node.label ?? node.title ?? node.id,
    projectID: node.kind === "project" ? node.details.projectID : null,
    parentID: parentIDFor(node, snapshot.nodes, edges),
    status: statusFor(node),
    // V1 deliberately contains no per-node timestamps. A snapshot timestamp is
    // the only truthful time datum until canonical operational records exist.
    updatedAt: now,
  })).sort((left, right) => compareIDs(left.id, right.id));
  const draftByID = new Map(drafts.map(node => [node.id, node]));
  const adjacent = new Map<string, string[]>();
  for (const edge of edges) {
    adjacent.set(edge.sourceID, [...(adjacent.get(edge.sourceID) ?? []), edge.targetID]);
    adjacent.set(edge.targetID, [...(adjacent.get(edge.targetID) ?? []), edge.sourceID]);
  }
  const projectIDFor = (nodeID: string): string | null => {
    const seen = new Set<string>([nodeID]); const pending = [nodeID]; const projects: string[] = [];
    while (pending.length) {
      const current = pending.shift()!;
      const node = draftByID.get(current);
      if (node?.kind === "project" && node.projectID) projects.push(node.projectID);
      for (const next of adjacent.get(current) ?? []) if (!seen.has(next)) { seen.add(next); pending.push(next); }
    }
    return projects.sort()[0] ?? null;
  };
  const nodes = drafts.map(node => ({ ...node, projectID: projectIDFor(node.id) }));
  const nodesByID = new Map(nodes.map(node => [node.id, node]));
  const children = new Map<string, string[]>();
  for (const node of nodes) if (node.parentID && nodesByID.has(node.parentID)) {
    children.set(node.parentID, [...(children.get(node.parentID) ?? []), node.id].sort());
  }
  return { nodes, edges, nodesByID, childrenByID: children };
}
