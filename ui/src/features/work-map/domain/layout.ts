import type { GraphNode } from "./graph";
import { isFinitePoint, type WorkMapPoint } from "./geometry";

export type WorkMapSceneMode = Readonly<{ kind: "constellation" }> | Readonly<{ kind: "project"; projectNodeID: string }>;
export type WorkMapLayout = Readonly<{ positions: Readonly<Record<string, WorkMapPoint>>; pinnedNodeIDs: ReadonlySet<string> }>;

const ATTEMPT_SPACING = 84;
const COLUMN_SPACING = 76;
const TASK_LANE_GAP = 120;
const compareIDs = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
const sorted = (nodes: readonly GraphNode[]) => [...nodes].sort((left, right) => compareIDs(left.id, right.id));

export function canonicalWorkMapLayout(nodes: readonly GraphNode[], mode: WorkMapSceneMode, pins: Readonly<Record<string, WorkMapPoint>>): WorkMapLayout {
  const positions = mode.kind === "constellation" ? constellationPositions(nodes) : projectPositions(nodes, mode.projectNodeID);
  const pinnedNodeIDs = new Set<string>();
  for (const [nodeID, point] of Object.entries(pins)) {
    if (positions[nodeID] && isFinitePoint(point)) {
      positions[nodeID] = point;
      pinnedNodeIDs.add(nodeID);
    }
  }
  return { positions, pinnedNodeIDs };
}

function constellationPositions(nodes: readonly GraphNode[]): Record<string, WorkMapPoint> {
  const projects = sorted(nodes.filter(node => node.kind === "project"));
  const positions: Record<string, WorkMapPoint> = {};
  const centers = new Map<string, WorkMapPoint>();
  for (const [index, project] of projects.entries()) {
    const point = projects.length === 1 ? { x: 0, y: 0 } : ringPoint(index, 8, 360, 260);
    positions[project.id] = point;
    centers.set(project.projectID, point);
  }
  const grouped = new Map<string, GraphNode[]>();
  for (const child of nodes.filter(node => node.kind !== "project")) grouped.set(child.projectID, [...(grouped.get(child.projectID) ?? []), child]);
  for (const children of grouped.values()) {
    const center = centers.get(children[0]!.projectID) ?? { x: 0, y: 0 };
    for (const [index, child] of sorted(children).entries()) {
      const offset = ringPoint(index, 6, 120, 72);
      positions[child.id] = { x: center.x + offset.x, y: center.y + offset.y };
    }
  }
  return positions;
}

function ringPoint(index: number, slots: number, baseRadius: number, additionalRadius: number): WorkMapPoint {
  const ring = Math.floor(index / slots);
  const slot = index % slots;
  const angle = (2 * Math.PI * slot) / slots;
  const radius = baseRadius + ring * additionalRadius;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

function projectPositions(nodes: readonly GraphNode[], projectNodeID: string): Record<string, WorkMapPoint> {
  const focusedProject = nodes.find(node => node.id === projectNodeID && node.kind === "project");
  if (!focusedProject) return {};
  const scoped = nodes.filter(node => node.projectID === focusedProject.projectID);
  const nodesByID = new Map(scoped.map(node => [node.id, node]));
  const taskRoots = sorted(scoped.filter(node => node.kind === "task_run" && taskRootID(node.id, nodesByID) === node.id));
  const taskRootIDs = new Set(taskRoots.map(node => node.id));
  const attempts = scoped.filter(node => node.kind === "agent_attempt");
  const gates = scoped.filter(node => node.kind === "gate");
  const outputs = scoped.filter(node => node.kind === "artifact" || node.kind === "human_input");
  const fallbacks = scoped.filter(node => !["project", "agent_attempt", "gate", "artifact", "human_input"].includes(node.kind) && !taskRootIDs.has(node.id));
  const attemptChildren = groupedByParent(attempts);
  const visited = new Set<string>();
  const attemptsByTask = new Map<string, GraphNode[]>();
  for (const task of taskRoots) attemptsByTask.set(task.id, attemptSubtree(task.id, attemptChildren, visited));
  const laneY = taskLanes(taskRoots, attemptsByTask, gates, outputs, fallbacks, nodesByID);
  const positions: Record<string, WorkMapPoint> = {};
  for (const project of sorted(scoped.filter(node => node.kind === "project"))) positions[project.id] = { x: -400, y: 0 };
  for (const task of taskRoots) positions[task.id] = { x: -240, y: laneY.get(task.id) ?? 0 };
  for (const task of taskRoots) placeAttempts(attemptsByTask.get(task.id) ?? [], laneY.get(task.id) ?? 0, nodesByID, positions);
  placeAttempts(sorted(attempts.filter(node => !visited.has(node.id))), 0, nodesByID, positions);
  placeColumn(gates, 180, nodesByID, laneY, positions);
  placeColumn(outputs, 300, nodesByID, laneY, positions);
  placeColumn(fallbacks, 400, nodesByID, laneY, positions);
  return positions;
}

function groupedByParent(nodes: readonly GraphNode[]): Map<string, GraphNode[]> {
  const grouped = new Map<string, GraphNode[]>();
  for (const node of nodes) if (node.parentID) grouped.set(node.parentID, [...(grouped.get(node.parentID) ?? []), node]);
  return grouped;
}

function attemptSubtree(parentID: string, children: ReadonlyMap<string, readonly GraphNode[]>, visited: Set<string>): GraphNode[] {
  const result: GraphNode[] = [];
  for (const child of sorted(children.get(parentID) ?? [])) {
    if (visited.has(child.id)) continue;
    visited.add(child.id);
    result.push(child, ...attemptSubtree(child.id, children, visited));
  }
  return result;
}

function taskLanes(taskRoots: readonly GraphNode[], attemptsByTask: ReadonlyMap<string, readonly GraphNode[]>, gates: readonly GraphNode[], outputs: readonly GraphNode[], fallbacks: readonly GraphNode[], nodesByID: ReadonlyMap<string, GraphNode>): Map<string, number> {
  const result = new Map<string, number>();
  let nextTop = 0;
  for (const task of taskRoots) {
    const halfHeight = Math.max(
      Math.max(0, (attemptsByTask.get(task.id)?.length ?? 0) - 1) * ATTEMPT_SPACING / 2,
      Math.max(0, countForTask(gates, task.id, nodesByID) - 1) * COLUMN_SPACING / 2,
      Math.max(0, countForTask(outputs, task.id, nodesByID) - 1) * COLUMN_SPACING / 2,
      Math.max(0, countForTask(fallbacks, task.id, nodesByID) - 1) * COLUMN_SPACING / 2,
    );
    const center = nextTop + halfHeight;
    result.set(task.id, center);
    nextTop = center + halfHeight + TASK_LANE_GAP;
  }
  return result;
}

function placeAttempts(attempts: readonly GraphNode[], taskY: number, nodesByID: ReadonlyMap<string, GraphNode>, positions: Record<string, WorkMapPoint>): void {
  for (const [index, attempt] of attempts.entries()) positions[attempt.id] = { x: Math.min(agentDepth(attempt.id, nodesByID) * 44, 132), y: taskY + centredY(index, attempts.length, ATTEMPT_SPACING) };
}

function placeColumn(nodes: readonly GraphNode[], x: number, nodesByID: ReadonlyMap<string, GraphNode>, laneY: ReadonlyMap<string, number>, positions: Record<string, WorkMapPoint>): void {
  const groups = new Map<string | null, GraphNode[]>();
  for (const node of nodes) {
    const key = taskRootID(node.id, nodesByID);
    groups.set(key, [...(groups.get(key) ?? []), node]);
  }
  for (const [rootID, group] of groups) for (const [index, node] of sorted(group).entries()) positions[node.id] = { x, y: ((rootID ? laneY.get(rootID) : undefined) ?? 0) + centredY(index, group.length, COLUMN_SPACING) };
}

function countForTask(nodes: readonly GraphNode[], taskID: string, nodesByID: ReadonlyMap<string, GraphNode>): number {
  return nodes.filter(node => taskRootID(node.id, nodesByID) === taskID).length;
}

function taskRootID(nodeID: string, nodesByID: ReadonlyMap<string, GraphNode>): string | null {
  let currentID: string | null = nodeID;
  let result: string | null = null;
  const visited = new Set<string>();
  while (currentID && !visited.has(currentID)) {
    visited.add(currentID);
    const node = nodesByID.get(currentID);
    if (!node) break;
    if (node.kind === "task_run") result = node.id;
    currentID = node.parentID;
  }
  return result;
}

function agentDepth(nodeID: string, nodesByID: ReadonlyMap<string, GraphNode>): number {
  let currentID = nodesByID.get(nodeID)?.parentID ?? null;
  let depth = 0;
  const visited = new Set<string>();
  while (currentID && !visited.has(currentID)) {
    visited.add(currentID);
    const node = nodesByID.get(currentID);
    if (!node) break;
    if (node.kind === "agent_attempt") depth++;
    currentID = node.parentID;
  }
  return depth;
}

function centredY(index: number, count: number, spacing: number): number {
  return (index - (count - 1) / 2) * spacing;
}
