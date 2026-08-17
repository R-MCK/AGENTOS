import type { ControlPlaneSnapshotV1 } from "@/domain/control-plane-v1";

export type WorkMapSnapshot = ControlPlaneSnapshotV1["workMap"];
export type SourceWorkMapNode = WorkMapSnapshot["nodes"][number];
export type SourceWorkMapEdge = WorkMapSnapshot["edges"][number];
export type WorkMapNodeKind = SourceWorkMapNode["kind"] | "history_group" | "overflow_group";
export type WorkMapNodeStatus = "running" | "waiting" | "blocked" | "passed" | "failed" | "completed" | "unknown" | "restricted";
export type GraphNode = Readonly<{ id: string; kind: WorkMapNodeKind; title: string; label: string; projectID: string; parentID: string | null; status: WorkMapNodeStatus; updatedAt: Date | null; runID: string | null }>;
export type GraphEdge = Readonly<SourceWorkMapEdge>;
export type WorkMapGraph = Readonly<{
  nodes: readonly GraphNode[]; edges: readonly GraphEdge[]; nodesByID: ReadonlyMap<string, GraphNode>; edgesByID: ReadonlyMap<string, GraphEdge>;
  childrenByID: ReadonlyMap<string, readonly string[]>; incomingByID: ReadonlyMap<string, readonly GraphEdge[]>; outgoingByID: ReadonlyMap<string, readonly GraphEdge[]>;
  ownership: Readonly<{ ancestorsByID: ReadonlyMap<string, readonly string[]>; hasTaskRunAncestorByID: ReadonlyMap<string, boolean>; parentLinkVisits: number }>;
}>;

const compareIDs = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
const activeStages = new Set(["queued", "preparing", "running", "validating", "remediating", "publishing_pr", "ready_for_human"]);
const waitingStages = new Set(["awaiting_input"]); const failedStages = new Set(["failed", "cancelled", "lost", "needs_attention"]);

function statusFor(node: SourceWorkMapNode): WorkMapNodeStatus {
  switch (node.kind) {
    case "project": return "unknown";
    case "shadow_ticket": return node.details.stage === "shadow_held" ? "restricted" : node.details.stage === "shadow_needs_attention" ? "blocked" : "unknown";
    case "task_run": case "agent_attempt":
      if (node.details.stage === "needs_attention") return "blocked";
      if (failedStages.has(node.details.stage)) return "failed";
      if (waitingStages.has(node.details.stage)) return "waiting";
      if (activeStages.has(node.details.stage)) return "running";
      return node.details.outcome === "PASS" ? "completed" : "unknown";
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
  const ancestorsByID = new Map<string, readonly string[]>(); const hasTaskRunAncestorByID = new Map<string, boolean>(); let parentLinkVisits = 0;
  for (const node of nodes) {
    if (ancestorsByID.has(node.id)) continue;
    const trail: string[] = []; let current: string | null = node.id;
    while (current !== null && !ancestorsByID.has(current)) { trail.push(current); const parentID: string | null = nodesByID.get(current)?.parentID ?? null; if (parentID !== null) parentLinkVisits++; current = parentID; }
    for (const id of trail.reverse()) { const parentID = nodesByID.get(id)?.parentID ?? null; const parent = parentID ? nodesByID.get(parentID) : undefined; const parentAncestors = parentID ? ancestorsByID.get(parentID) ?? [] : []; ancestorsByID.set(id, parentID ? [parentID, ...parentAncestors] : []); hasTaskRunAncestorByID.set(id, parent?.kind === "task_run" || (parentID ? hasTaskRunAncestorByID.get(parentID) === true : false)); }
  }
  const edges = snapshot.edges.filter(edge => nodesByID.has(edge.sourceID) && nodesByID.has(edge.targetID)).slice().sort((a, b) => compareIDs(a.id, b.id));
  const edgesByID = new Map(edges.map(edge => [edge.id, edge]));
  const children = new Map<string, string[]>(); const incoming = new Map<string, GraphEdge[]>(); const outgoing = new Map<string, GraphEdge[]>();
  for (const node of nodes) if (node.parentID) { const values = children.get(node.parentID) ?? []; values.push(node.id); children.set(node.parentID, values); }
  for (const edge of edges) { const out = outgoing.get(edge.sourceID) ?? []; out.push(edge); outgoing.set(edge.sourceID, out); const input = incoming.get(edge.targetID) ?? []; input.push(edge); incoming.set(edge.targetID, input); }
  for (const values of children.values()) values.sort(compareIDs);
  for (const values of incoming.values()) values.sort((left, right) => compareIDs(left.id, right.id));
  for (const values of outgoing.values()) values.sort((left, right) => compareIDs(left.id, right.id));
  return { nodes, edges, nodesByID, edgesByID, childrenByID: children, incomingByID: incoming, outgoingByID: outgoing, ownership: { ancestorsByID, hasTaskRunAncestorByID, parentLinkVisits } };
}
