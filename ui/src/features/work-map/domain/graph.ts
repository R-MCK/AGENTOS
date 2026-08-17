import type { ControlPlaneSnapshotV1 } from "@/domain/control-plane-v1";

export type WorkMapSnapshot = ControlPlaneSnapshotV1["workMap"];
export type SourceWorkMapNode = WorkMapSnapshot["nodes"][number];
export type SourceWorkMapEdge = WorkMapSnapshot["edges"][number];
export type WorkMapNodeKind = SourceWorkMapNode["kind"] | "history_group" | "overflow_group";
export type WorkMapNodeStatus = "running" | "waiting" | "blocked" | "passed" | "failed" | "completed" | "unknown" | "restricted";
export type GraphNode = Readonly<{ id: string; kind: WorkMapNodeKind; title: string; label: string; projectID: string; parentID: string | null; status: WorkMapNodeStatus; updatedAt: Date | null; runID: string | null }>;
export type GraphEdge = Readonly<SourceWorkMapEdge>;
export type WorkMapGraph = Readonly<{
  nodes: readonly GraphNode[]; edges: readonly GraphEdge[]; nodesByID: ReadonlyMap<string, GraphNode>;
  childrenByID: ReadonlyMap<string, readonly string[]>; incomingByID: ReadonlyMap<string, readonly GraphEdge[]>; outgoingByID: ReadonlyMap<string, readonly GraphEdge[]>;
}>;

const compareIDs = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
const activeStages = new Set(["queued", "preparing", "running", "validating", "remediating", "publishing_pr", "ready_for_human"]);
const waitingStages = new Set(["awaiting_input"]); const failedStages = new Set(["failed", "cancelled", "lost", "needs_attention"]);

function statusFor(node: SourceWorkMapNode): WorkMapNodeStatus {
  switch (node.kind) {
    case "project": return "unknown";
    case "shadow_ticket": return node.details.stage === "shadow_held" ? "restricted" : node.details.stage === "shadow_needs_attention" ? "blocked" : "unknown";
    case "task_run": case "agent_attempt":
      if (node.details.outcome === "PASS") return "completed";
      if (failedStages.has(node.details.stage)) return "failed";
      if (waitingStages.has(node.details.stage)) return "waiting";
      return activeStages.has(node.details.stage) ? "running" : "unknown";
    case "gate": case "artifact": return node.details.outcome === "PASS" ? "passed" : node.details.outcome === "FAIL" ? "failed" : "unknown";
    case "runner": return node.details.health === "offline" ? "unknown" : "running";
    case "human_input": return node.details.status === "open" ? "waiting" : node.details.outcome === "PASS" ? "passed" : node.details.outcome === "FAIL" ? "failed" : "unknown";
  }
}

function runIDFor(node: SourceWorkMapNode): string | null {
  switch (node.kind) { case "task_run": return node.id; case "agent_attempt": case "gate": case "artifact": case "human_input": return node.details.runID; default: return null; }
}

/** Indexes the validated, explicitly-owned wire graph. It never infers ownership from edges. */
export function createWorkMapGraph(snapshot: WorkMapSnapshot): WorkMapGraph {
  const nodes = snapshot.nodes.map(node => ({ id: node.id, kind: node.kind, title: node.title ?? node.label ?? node.id, label: node.label ?? node.title ?? node.id, projectID: node.projectID, parentID: node.parentID, status: statusFor(node), updatedAt: node.updatedAt ? new Date(node.updatedAt) : null, runID: runIDFor(node) })).sort((a, b) => compareIDs(a.id, b.id));
  const nodesByID = new Map(nodes.map(node => [node.id, node]));
  const edges = snapshot.edges.filter(edge => nodesByID.has(edge.sourceID) && nodesByID.has(edge.targetID)).slice().sort((a, b) => compareIDs(a.id, b.id));
  const children = new Map<string, string[]>(); const incoming = new Map<string, GraphEdge[]>(); const outgoing = new Map<string, GraphEdge[]>();
  for (const node of nodes) if (node.parentID) children.set(node.parentID, [...(children.get(node.parentID) ?? []), node.id].sort(compareIDs));
  for (const edge of edges) { outgoing.set(edge.sourceID, [...(outgoing.get(edge.sourceID) ?? []), edge]); incoming.set(edge.targetID, [...(incoming.get(edge.targetID) ?? []), edge]); }
  return { nodes, edges, nodesByID, childrenByID: children, incomingByID: incoming, outgoingByID: outgoing };
}
