import type { GraphEdge, GraphNode, WorkMapGraph, WorkMapNodeKind, WorkMapNodeStatus, WorkMapSnapshot } from "./graph";
import { createWorkMapGraph } from "./graph";

export type WorkMapTimeRange = "live" | "24h" | "7d" | "30d" | "all";
export type WorkMapFilter = Readonly<{ timeRange: WorkMapTimeRange; query: string; statuses: ReadonlySet<WorkMapNodeStatus>; kinds: ReadonlySet<WorkMapNodeKind>; projectID: string | null; taskID: string | null; agentID: string | null; runnerID: string | null; gateID: string | null }>;
export type WorkMapProjectionExpansion = Readonly<{ requestedGroupID: string | null }>;
export type WorkMapRenderBudget = Readonly<{ maxNodes: number; maxEdges: number }>;
export type WorkMapProjection = Readonly<{ nodes: readonly GraphNode[]; edges: readonly GraphEdge[]; nodeIDs: ReadonlySet<string>; expansionMembers: ReadonlyMap<string, ReadonlySet<string>>; expansionEdges: ReadonlyMap<string, ReadonlySet<string>> }>;
export const DEFAULT_WORK_MAP_FILTER: WorkMapFilter = { timeRange: "live", query: "", statuses: new Set(), kinds: new Set(), projectID: null, taskID: null, agentID: null, runnerID: null, gateID: null };
export const DEFAULT_RENDER_BUDGET: WorkMapRenderBudget = { maxNodes: 250, maxEdges: 500 };

const LIVE = new Set<WorkMapNodeStatus>(["running", "waiting", "blocked", "unknown"]);
const protectedStatuses = new Set<WorkMapNodeStatus>(["running", "waiting", "blocked", "restricted", "unknown"]);
const compareIDs = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
const emptyProjection = (): WorkMapProjection => ({ nodes: [], edges: [], nodeIDs: new Set(), expansionMembers: new Map(), expansionEdges: new Map() });

function descendants(seed: string, graph: WorkMapGraph): Set<string> { const ids = new Set([seed]); const pending = [seed]; while (pending.length) for (const child of graph.childrenByID.get(pending.pop()!) ?? []) if (!ids.has(child)) { ids.add(child); pending.push(child); } return ids; }
function ancestors(ids: ReadonlySet<string>, graph: WorkMapGraph): Set<string> { const result = new Set(ids); const pending = [...ids]; while (pending.length) { const parent = graph.nodesByID.get(pending.pop()!)?.parentID; if (parent && !result.has(parent)) { result.add(parent); pending.push(parent); } } return result; }

function entityScope(seed: string, graph: WorkMapGraph): Set<string> {
  const node = graph.nodesByID.get(seed); if (!node) return new Set();
  const result = descendants(seed, graph);
  if (node.kind === "runner") for (const edge of [...(graph.incomingByID.get(seed) ?? []), ...(graph.outgoingByID.get(seed) ?? [])]) {
    if (edge.relationship !== "delegates_to" && edge.relationship !== "executes") continue;
    const other = graph.nodesByID.get(edge.sourceID === seed ? edge.targetID : edge.sourceID);
    if (other && other.projectID === node.projectID) result.add(other.id);
  }
  return result;
}

function selectedScope(graph: WorkMapGraph, filter: WorkMapFilter): Set<string> | null {
  const selections = [filter.taskID, filter.agentID, filter.runnerID, filter.gateID].filter((value): value is string => value !== null).map(id => entityScope(id, graph));
  return selections.length ? selections.slice(1).reduce((current, next) => new Set([...current].filter(id => next.has(id))), selections[0]!) : null;
}

function cutoff(range: WorkMapTimeRange, now: Date): number | null { if (range === "all" || range === "live") return null; return now.getTime() - (range === "24h" ? 24 : range === "7d" ? 168 : 720) * 3_600_000; }
function matches(node: GraphNode, filter: WorkMapFilter, scope: Set<string> | null, now: Date): boolean {
  if (filter.projectID && node.projectID !== filter.projectID) return false;
  if (filter.kinds.size && !filter.kinds.has(node.kind)) return false;
  if (filter.statuses.size && !filter.statuses.has(node.status)) return false;
  if (scope && !scope.has(node.id)) return false;
  if (filter.timeRange === "live" && !LIVE.has(node.status)) return false;
  const from = cutoff(filter.timeRange, now); if (from !== null && (node.updatedAt === null || node.updatedAt.getTime() < from)) return false;
  const query = filter.query.trim().toLowerCase(); return !query || node.title.toLowerCase().includes(query) || node.label.toLowerCase().includes(query);
}

function flatten(ids: ReadonlySet<string>, edges: ReadonlySet<string>, members: ReadonlyMap<string, ReadonlySet<string>>, edgeMembers: ReadonlyMap<string, ReadonlySet<string>>): [Set<string>, Set<string>] {
  const realIDs = new Set<string>(); const realEdges = new Set<string>(edges);
  for (const id of ids) { const nested = members.get(id); if (nested) { const [nodes, nestedEdges] = flatten(nested, edgeMembers.get(id) ?? new Set(), members, edgeMembers); nodes.forEach(value => realIDs.add(value)); nestedEdges.forEach(value => realEdges.add(value)); } else realIDs.add(id); }
  return [realIDs, realEdges];
}
function aggregate(kind: "history_group" | "overflow_group", members: ReadonlySet<string>, edges: ReadonlySet<string>, graph: WorkMapGraph, continuationFrom: string | null = null): GraphNode {
  const first = [...members, ...edges].sort(compareIDs)[0] ?? "empty"; const projectID = graph.nodesByID.get([...members][0] ?? "")?.projectID ?? graph.nodes[0]?.projectID ?? "";
  const prefix = kind === "history_group" ? "history" : continuationFrom ? `overflow:continuation:${continuationFrom}` : "overflow";
  return { id: `${prefix}:${projectID}:${first}:${members.size}:${edges.size}`, kind, title: kind === "history_group" ? "Earlier history" : "Additional matching work", label: kind === "history_group" ? "Earlier history" : "Additional matching work", projectID, parentID: projectID || null, status: kind === "history_group" ? "completed" : "unknown", updatedAt: null, runID: null };
}

/** Returns completed task roots using explicit ownership, including intermediate non-task parents. */
export function completedTaskRootIDs(graph: WorkMapGraph, visible: ReadonlySet<string>): readonly string[] {
  const known = new Map<string, boolean>();
  const hasTaskAncestor = (node: GraphNode) => { if (known.has(node.id)) return known.get(node.id)!; let parent = node.parentID; const seen = new Set<string>(); while (parent && !seen.has(parent)) { seen.add(parent); const current = graph.nodesByID.get(parent); if (!current) break; if (current.kind === "task_run") { known.set(node.id, true); return true; } if (known.has(current.id)) { const result = known.get(current.id)!; known.set(node.id, result); return result; } parent = current.parentID; } known.set(node.id, false); return false; };
  return graph.nodes.filter(node => visible.has(node.id) && node.kind === "task_run" && node.status === "completed" && !hasTaskAncestor(node)).sort((a, b) => (a.updatedAt?.getTime() ?? -Infinity) - (b.updatedAt?.getTime() ?? -Infinity) || compareIDs(a.id, b.id)).map(node => node.id);
}

function projectBounded(graph: WorkMapGraph, visible: Set<string>, budget: WorkMapRenderBudget, skipHistory: boolean, preferredEdges: ReadonlySet<string> = new Set(), forceNodes: ReadonlySet<string> = new Set(), continuationFrom: string | null = null): WorkMapProjection {
  const maxNodes = Math.max(0, Math.floor(budget.maxNodes)); const maxEdges = Math.max(0, Math.floor(budget.maxEdges)); if (!maxNodes) return emptyProjection();
  const renderable = graph.edges.filter(edge => visible.has(edge.sourceID) && visible.has(edge.targetID)); const incidence = new Map<string, string[]>(); const edgeByID = new Map(renderable.map(edge => [edge.id, edge]));
  for (const edge of renderable) { const source = incidence.get(edge.sourceID) ?? []; source.push(edge.id); incidence.set(edge.sourceID, source); const target = incidence.get(edge.targetID) ?? []; target.push(edge.id); incidence.set(edge.targetID, target); }
  const subtreeCache = new Map<string, Set<string>>(); const subtree = (id: string) => subtreeCache.get(id) ?? (() => { const value = descendants(id, graph); subtreeCache.set(id, value); return value; })();
  const hidden = new Set<string>(); const hiddenEdges = new Set<string>(); const hiddenProjects = new Set<string>(); let remainingEdges = renderable.length;
  const roots = completedTaskRootIDs(graph, visible).map(id => graph.nodesByID.get(id)!);
  if (!skipHistory) for (const root of roots) { if (visible.size - hidden.size + hiddenProjects.size <= maxNodes && remainingEdges <= maxEdges) break; const members = subtree(root.id); if ([...members].some(id => protectedStatuses.has(graph.nodesByID.get(id)?.status ?? "unknown"))) continue; for (const id of members) if (!hidden.has(id)) { hidden.add(id); hiddenProjects.add(graph.nodesByID.get(id)!.projectID); for (const edgeID of incidence.get(id) ?? []) if (!hiddenEdges.has(edgeID)) { hiddenEdges.add(edgeID); remainingEdges--; } } }
  const groupsByProject = new Map<string, Set<string>>(); for (const id of hidden) { const projectID = graph.nodesByID.get(id)!.projectID; groupsByProject.set(projectID, new Set([...(groupsByProject.get(projectID) ?? []), id])); }
  const hiddenEdgesByProject = new Map<string, Set<string>>(); for (const edgeID of hiddenEdges) { const edge = edgeByID.get(edgeID)!; for (const endpoint of [edge.sourceID, edge.targetID]) if (hidden.has(endpoint)) { const projectID = graph.nodesByID.get(endpoint)!.projectID; const values = hiddenEdgesByProject.get(projectID) ?? new Set<string>(); values.add(edgeID); hiddenEdgesByProject.set(projectID, values); } }
  const aggregateMembers = new Map<string, ReadonlySet<string>>(); const aggregateEdges = new Map<string, ReadonlySet<string>>(); const history = [...groupsByProject.entries()].map(([projectID, ids]) => { const edgeIDs = hiddenEdgesByProject.get(projectID) ?? new Set<string>(); const group = aggregate("history_group", ids, edgeIDs, graph); aggregateMembers.set(group.id, ids); aggregateEdges.set(group.id, edgeIDs); return group; });
  const retained = new Set([...visible].filter(id => !hidden.has(id))); let realNodes = graph.nodes.filter(node => retained.has(node.id)); let edges = renderable.filter(edge => retained.has(edge.sourceID) && retained.has(edge.targetID)); const allNodes = [...realNodes, ...history];
  if (allNodes.length <= maxNodes && edges.length <= maxEdges) { const nodes = allNodes.sort((a, b) => compareIDs(a.id, b.id)); return { nodes, edges: edges.slice(0, maxEdges), nodeIDs: new Set(nodes.map(node => node.id)), expansionMembers: aggregateMembers, expansionEdges: aggregateEdges }; }
  const capacity = Math.max(0, maxNodes - 1); const keep = new Set<string>(); const rank = (node: GraphNode) => node.kind === "project" ? 0 : node.status === "blocked" ? 1 : node.status === "waiting" ? 2 : node.status === "unknown" ? 3 : node.status === "failed" ? 4 : node.status === "restricted" ? 5 : 6;
  for (const id of [...forceNodes].sort(compareIDs)) { const required = ancestors(new Set([id]), graph); const extra = [...required].filter(value => retained.has(value) && !keep.has(value)); if (keep.size + extra.length <= capacity) extra.forEach(value => keep.add(value)); }
  for (const node of allNodes.sort((a, b) => rank(a) - rank(b) || (b.updatedAt?.getTime() ?? -Infinity) - (a.updatedAt?.getTime() ?? -Infinity) || compareIDs(a.id, b.id))) { const needed = node.kind === "history_group" || node.kind === "overflow_group" ? new Set([node.id]) : ancestors(new Set([node.id]), graph); const extra = [...needed].filter(id => (retained.has(id) || aggregateMembers.has(id)) && !keep.has(id)); if (keep.size + extra.length <= capacity) extra.forEach(id => keep.add(id)); }
  const keptNodes = allNodes.filter(node => keep.has(node.id)); const orderedEdges = edges.slice().sort((left, right) => (preferredEdges.has(left.id) === preferredEdges.has(right.id) ? compareIDs(left.id, right.id) : preferredEdges.has(left.id) ? -1 : 1)); const keptEdges = orderedEdges.filter(edge => keep.has(edge.sourceID) && keep.has(edge.targetID)).slice(0, maxEdges); const keptEdgeIDs = new Set(keptEdges.map(edge => edge.id)); const hiddenIDs = new Set(allNodes.filter(node => !keep.has(node.id)).map(node => node.id)); const overflowEdges = new Set(edges.filter(edge => !keptEdgeIDs.has(edge.id)).map(edge => edge.id)); const [realMembers, realEdgeIDs] = flatten(hiddenIDs, overflowEdges, aggregateMembers, aggregateEdges); const overflow = aggregate("overflow_group", realMembers, realEdgeIDs, graph, continuationFrom); const nodes = [...keptNodes, overflow].sort((a, b) => compareIDs(a.id, b.id));
  const outputMembers = new Map([...aggregateMembers].filter(([id]) => keep.has(id))); const outputEdges = new Map([...aggregateEdges].filter(([id]) => keep.has(id))); outputMembers.set(overflow.id, realMembers); outputEdges.set(overflow.id, realEdgeIDs);
  return { nodes, edges: keptEdges, nodeIDs: new Set(nodes.map(node => node.id)), expansionMembers: outputMembers, expansionEdges: outputEdges };
}

export function projectWorkMap(snapshot: WorkMapSnapshot, filter: WorkMapFilter, expansion: WorkMapProjectionExpansion, now: Date, budget: WorkMapRenderBudget): WorkMapProjection {
  const graph = createWorkMapGraph(snapshot); const direct = new Set(graph.nodes.filter(node => matches(node, filter, selectedScope(graph, filter), now)).map(node => node.id)); const base = projectBounded(graph, ancestors(direct, graph), budget, false); const groupID = expansion.requestedGroupID; if (!groupID) return base;
  const members = base.expansionMembers.get(groupID); if (!members) return base;
  const eligible = new Set([...members].filter(id => direct.has(id)));
  const edgeIDs = base.expansionEdges.get(groupID) ?? new Set();
  for (const edgeID of edgeIDs) { const edge = graph.edgesByID.get(edgeID); if (edge && (direct.has(edge.sourceID) || direct.has(edge.targetID))) { eligible.add(edge.sourceID); eligible.add(edge.targetID); } }
  if (!eligible.size) return base;
  return projectBounded(graph, ancestors(eligible, graph), budget, true, edgeIDs, eligible, groupID);
}
