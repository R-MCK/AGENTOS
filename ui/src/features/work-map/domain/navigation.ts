import type { WorkMapConnection, WorkMapPositions } from "./physics";

export type WorkMapNavigationDirection = "up" | "down" | "left" | "right";

export function keyboardDestination(selectedID: string, direction: WorkMapNavigationDirection, positions: WorkMapPositions, edges: readonly WorkMapConnection[]): string | null {
  const origin = positions[selectedID];
  if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) return null;
  const connected = new Set<string>();
  for (const edge of edges) {
    if (edge.sourceID === selectedID) connected.add(edge.targetID);
    if (edge.targetID === selectedID) connected.add(edge.sourceID);
  }
  const candidates = [...connected].flatMap(id => {
    const point = positions[id];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return [];
    const directionalDistance = direction === "up" ? origin.y - point.y : direction === "down" ? point.y - origin.y : direction === "left" ? origin.x - point.x : point.x - origin.x;
    return directionalDistance > 0 && Number.isFinite(directionalDistance) ? [{ id, directionalDistance }] : [];
  });
  candidates.sort((left, right) => left.directionalDistance - right.directionalDistance || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  return candidates[0]?.id ?? null;
}
