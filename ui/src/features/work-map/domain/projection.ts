import type { GraphEdge, GraphNode, WorkMapGraph, WorkMapNodeKind, WorkMapNodeStatus, WorkMapSnapshot } from "./graph";
import { createWorkMapGraph } from "./graph";

export type WorkMapTimeRange = "live" | "24h" | "7d" | "30d" | "all";
export type WorkMapFilter = Readonly<{
  timeRange: WorkMapTimeRange;
  query: string;
  statuses: ReadonlySet<WorkMapNodeStatus>;
  kinds: ReadonlySet<WorkMapNodeKind>;
  projectID: string | null;
  taskID: string | null;
  agentID: string | null;
  runnerID: string | null;
  gateID: string | null;
}>;
export type WorkMapProjectionExpansion = Readonly<{
  requestedGroupID: string | null;
  memberIDs?: ReadonlySet<string>;
  edgeIDs?: ReadonlySet<string>;
}>;
export type WorkMapRenderBudget = Readonly<{ maxNodes: number; maxEdges: number }>;
export type WorkMapProjection = Readonly<{
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  nodeIDs: ReadonlySet<string>;
  expansionMembers: ReadonlyMap<string, ReadonlySet<string>>;
  expansionEdges: ReadonlyMap<string, ReadonlySet<string>>;
}>;

export const DEFAULT_WORK_MAP_FILTER: WorkMapFilter = {
  timeRange: "live", query: "", statuses: new Set(), kinds: new Set(), projectID: null, taskID: null, agentID: null, runnerID: null, gateID: null,
};
export const DEFAULT_RENDER_BUDGET: WorkMapRenderBudget = { maxNodes: 250, maxEdges: 500 };

const LIVE = new Set<WorkMapNodeStatus>(["running", "waiting", "blocked", "unknown"]);
const protectedStatuses = new Set<WorkMapNodeStatus>(["running", "waiting", "blocked", "restricted"]);
const compareIDs = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

function cutoff(range: WorkMapTimeRange, now: Date): number | null {
  if (range === "all" || range === "live") return null;
  const hours = range === "24h" ? 24 : range === "7d" ? 24 * 7 : 24 * 30;
  return now.getTime() - hours * 60 * 60 * 1000;
}

function scopeIDs(graph: WorkMapGraph, selected: readonly (string | null)[]): Set<string> | null {
  const ids = selected.filter((id): id is string => id !== null);
  if (ids.length === 0) return null;
  const scopes = ids.map(seed => {
    const seen = new Set<string>([seed]);
    const pending = [seed];
    while (pending.length) {
      const current = pending.pop()!;
      for (const child of graph.childrenByID.get(current) ?? []) if (!seen.has(child)) { seen.add(child); pending.push(child); }
      for (const edge of graph.edges) if (edge.sourceID === current && !seen.has(edge.targetID)) { seen.add(edge.targetID); pending.push(edge.targetID); }
    }
    return seen;
  });
  return scopes.slice(1).reduce((intersection, next) => new Set([...intersection].filter(id => next.has(id))), scopes[0]!);
}

function ancestorClosure(ids: ReadonlySet<string>, graph: WorkMapGraph): Set<string> {
  const visible = new Set(ids);
  const pending = [...ids];
  while (pending.length) {
    const parentID = graph.nodesByID.get(pending.pop()!)?.parentID;
    if (parentID && graph.nodesByID.has(parentID) && !visible.has(parentID)) { visible.add(parentID); pending.push(parentID); }
  }
  return visible;
}

function matches(node: GraphNode, filter: WorkMapFilter, scoped: Set<string> | null, now: Date): boolean {
  if (filter.projectID && node.projectID !== filter.projectID && node.id !== filter.projectID) return false;
  if (filter.kinds.size && !filter.kinds.has(node.kind)) return false;
  if (filter.statuses.size && !filter.statuses.has(node.status)) return false;
  if (scoped && !scoped.has(node.id)) return false;
  if (filter.timeRange === "live" && !LIVE.has(node.status)) return false;
  const timeCutoff = cutoff(filter.timeRange, now);
  if (timeCutoff !== null && node.updatedAt.getTime() < timeCutoff) return false;
  const query = filter.query.trim().toLowerCase();
  return !query || node.id.toLowerCase().includes(query) || node.title.toLowerCase().includes(query) || node.label.toLowerCase().includes(query);
}

function descendants(rootID: string, visible: ReadonlySet<string>, graph: WorkMapGraph): Set<string> {
  const found = new Set<string>([rootID]); const pending = [rootID];
  while (pending.length) for (const child of graph.childrenByID.get(pending.pop()!) ?? []) if (visible.has(child) && !found.has(child)) { found.add(child); pending.push(child); }
  return found;
}

function syntheticGroup(kind: "history_group" | "overflow_group", ids: ReadonlySet<string>, edgeIDs: ReadonlySet<string>, graph: WorkMapGraph): GraphNode {
  const first = [...ids, ...edgeIDs].sort()[0] ?? "empty";
  const projectID = graph.nodes.find(node => ids.has(node.id))?.projectID ?? null;
  return {
    id: `${kind === "history_group" ? "history" : "overflow"}:${projectID ?? "all"}:${first}:${ids.size}:${edgeIDs.size}`,
    kind, title: kind === "history_group" ? "Earlier history" : "Additional active work", label: kind === "history_group" ? "Earlier history" : "Additional active work",
    projectID, parentID: null, status: kind === "history_group" ? "completed" : "unknown", updatedAt: new Date(0),
  };
}

function budgetProjection(graph: WorkMapGraph, visibleIDs: Set<string>, budget: WorkMapRenderBudget): WorkMapProjection {
  const maxNodes = Math.max(0, Math.floor(budget.maxNodes)); const maxEdges = Math.max(0, Math.floor(budget.maxEdges));
  if (maxNodes === 0) return { nodes: [], edges: [], nodeIDs: new Set(), expansionMembers: new Map(), expansionEdges: new Map() };
  const renderableEdges = graph.edges.filter(edge => visibleIDs.has(edge.sourceID) && visibleIDs.has(edge.targetID));
  const hidden = new Set<string>(); const historyMembers = new Map<string, ReadonlySet<string>>(); const historyEdges = new Map<string, ReadonlySet<string>>();
  const completedRoots = graph.nodes.filter(node => visibleIDs.has(node.id) && node.kind === "task_run" && node.status === "completed" && !node.parentID?.startsWith("task:"))
    .sort((left, right) => left.updatedAt.getTime() - right.updatedAt.getTime() || compareIDs(left.id, right.id));
  for (const root of completedRoots) {
    const historyCount = new Set([...hidden].map(id => graph.nodesByID.get(id)?.projectID ?? "all")).size;
    if (visibleIDs.size - hidden.size + historyCount <= maxNodes && renderableEdges.filter(edge => !hidden.has(edge.sourceID) && !hidden.has(edge.targetID)).length <= maxEdges) break;
    const members = descendants(root.id, visibleIDs, graph);
    if ([...members].some(id => protectedStatuses.has(graph.nodesByID.get(id)?.status ?? "unknown"))) continue;
    for (const id of members) hidden.add(id);
  }
  const hiddenByProject = new Map<string, Set<string>>();
  for (const id of hidden) {
    const key = graph.nodesByID.get(id)?.projectID ?? "all";
    hiddenByProject.set(key, new Set([...(hiddenByProject.get(key) ?? []), id]));
  }
  const historyNodes = [...hiddenByProject.entries()].map(([projectID, members]) => {
    const related = new Set(renderableEdges.filter(edge => members.has(edge.sourceID) || members.has(edge.targetID)).map(edge => edge.id));
    const group = syntheticGroup("history_group", members, related, graph);
    const scoped = { ...group, projectID: projectID === "all" ? null : projectID };
    historyMembers.set(scoped.id, members); historyEdges.set(scoped.id, related); return scoped;
  });
  let retained = new Set([...visibleIDs].filter(id => !hidden.has(id)));
  let edges = renderableEdges.filter(edge => retained.has(edge.sourceID) && retained.has(edge.targetID));
  let nodes = graph.nodes.filter(node => retained.has(node.id));
  if (nodes.length + historyNodes.length <= maxNodes && edges.length <= maxEdges) {
    nodes = [...nodes, ...historyNodes].sort((left, right) => compareIDs(left.id, right.id));
    return { nodes, edges: edges.slice(0, maxEdges), nodeIDs: new Set(nodes.map(node => node.id)), expansionMembers: historyMembers, expansionEdges: historyEdges };
  }
  const capacity = Math.max(0, maxNodes - 1); const retainedOverflow = new Set<string>();
  const priority = [...nodes].sort((left, right) => {
    const rank = (node: GraphNode) => node.kind === "project" ? 0 : node.status === "blocked" ? 1 : node.status === "waiting" ? 2 : node.status === "failed" ? 3 : node.status === "restricted" ? 4 : 5;
    return rank(left) - rank(right) || right.updatedAt.getTime() - left.updatedAt.getTime() || compareIDs(left.id, right.id);
  });
  for (const candidate of priority) {
    const needed = ancestorClosure(new Set([candidate.id]), graph);
    const additions = [...needed].filter(id => retained.has(id) && !retainedOverflow.has(id));
    if (retainedOverflow.size + additions.length <= capacity) additions.forEach(id => retainedOverflow.add(id));
  }
  const hiddenNodes = new Set([...retained].filter(id => !retainedOverflow.has(id)));
  const keptEdges = edges.filter(edge => retainedOverflow.has(edge.sourceID) && retainedOverflow.has(edge.targetID)).slice(0, maxEdges);
  const hiddenEdges = new Set(edges.filter(edge => !keptEdges.some(kept => kept.id === edge.id)).map(edge => edge.id));
  const overflow = syntheticGroup("overflow_group", hiddenNodes, hiddenEdges, graph);
  const finalNodes = [...graph.nodes.filter(node => retainedOverflow.has(node.id)), overflow].sort((left, right) => compareIDs(left.id, right.id));
  const members = new Map(historyMembers); members.set(overflow.id, hiddenNodes);
  const provenanceEdges = new Map(historyEdges); provenanceEdges.set(overflow.id, hiddenEdges);
  return { nodes: finalNodes, edges: keptEdges, nodeIDs: new Set(finalNodes.map(node => node.id)), expansionMembers: members, expansionEdges: provenanceEdges };
}

export function projectWorkMap(snapshot: WorkMapSnapshot, filter: WorkMapFilter, expansion: WorkMapProjectionExpansion, now: Date, budget: WorkMapRenderBudget): WorkMapProjection {
  const graph = createWorkMapGraph(snapshot, now);
  const scoped = scopeIDs(graph, [filter.taskID, filter.agentID, filter.runnerID, filter.gateID]);
  const direct = new Set(graph.nodes.filter(node => matches(node, filter, scoped, now)).map(node => node.id));
  const visible = ancestorClosure(direct, graph);
  const base = budgetProjection(graph, visible, budget);
  if (!expansion.requestedGroupID) return base;
  const memberIDs = expansion.memberIDs ?? base.expansionMembers.get(expansion.requestedGroupID);
  const edgeIDs = expansion.edgeIDs ?? base.expansionEdges.get(expansion.requestedGroupID);
  if (!memberIDs && !edgeIDs) return base;
  const focused = new Set([...memberIDs ?? []].filter(id => direct.has(id)));
  for (const edge of graph.edges) if (edgeIDs?.has(edge.id) && (direct.has(edge.sourceID) || direct.has(edge.targetID))) { focused.add(edge.sourceID); focused.add(edge.targetID); }
  return focused.size ? budgetProjection(graph, ancestorClosure(focused, graph), budget) : base;
}
