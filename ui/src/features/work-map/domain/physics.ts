import { isFinitePoint, WORK_MAP_MOTION, type WorkMapPoint } from "./geometry";

export type WorkMapPositions = Readonly<Record<string, WorkMapPoint>>;
export type WorkMapPhysicsLayout = Readonly<{ positions: WorkMapPositions; pinnedNodeIDs: ReadonlySet<string> }>;
export type WorkMapConnection = Readonly<{ sourceID: string; targetID: string }>;
export type WorkMapPhysicsResolution = Readonly<{ positions: WorkMapPositions; affectedNodeIDs: ReadonlySet<string> }>;

const NEIGHBOUR_SEPARATION = 190;

export function resolveDrag({ draggedID, target, layout, edges, visibleNodeIDs, taskAnchorIDs }: Readonly<{ draggedID: string; target: WorkMapPoint; layout: WorkMapPhysicsLayout; edges: readonly WorkMapConnection[]; visibleNodeIDs: ReadonlySet<string>; taskAnchorIDs: ReadonlySet<string> }>): WorkMapPhysicsResolution {
  const positions = recoverFinitePositions(layout.positions);
  if (!positions[draggedID] || !visibleNodeIDs.has(draggedID) || !isFinitePoint(target)) return { positions, affectedNodeIDs: new Set() };
  const next = { ...positions, [draggedID]: target };
  const affectedNodeIDs = new Set([draggedID]);
  const connected = new Set<string>();
  for (const edge of edges) {
    if (edge.sourceID === draggedID) connected.add(edge.targetID);
    if (edge.targetID === draggedID) connected.add(edge.sourceID);
  }
  for (const neighbourID of [...connected].sort()) {
    const origin = positions[neighbourID];
    if (!origin || !visibleNodeIDs.has(neighbourID) || layout.pinnedNodeIDs.has(neighbourID) || taskAnchorIDs.has(neighbourID)) continue;
    const dx = origin.x - target.x;
    const dy = origin.y - target.y;
    const distance = Math.hypot(dx, dy);
    if (!Number.isFinite(distance) || distance >= NEIGHBOUR_SEPARATION) continue;
    const direction = distance > Number.EPSILON ? { x: dx / distance, y: dy / distance } : deterministicDirection(neighbourID);
    const step = Math.min(WORK_MAP_MOTION.neighbourMaximumStep, NEIGHBOUR_SEPARATION - distance);
    next[neighbourID] = { x: origin.x + direction.x * step, y: origin.y + direction.y * step };
    affectedNodeIDs.add(neighbourID);
  }
  return { positions: next, affectedNodeIDs };
}

export function releaseVelocity(translation: WorkMapPoint, predictedEndTranslation: WorkMapPoint): WorkMapPoint {
  if (!isFinitePoint(translation) || !isFinitePoint(predictedEndTranslation)) return { x: 0, y: 0 };
  const raw = { x: predictedEndTranslation.x - translation.x, y: predictedEndTranslation.y - translation.y };
  const magnitude = Math.hypot(raw.x, raw.y);
  if (!Number.isFinite(magnitude) || magnitude === 0) return { x: 0, y: 0 };
  const factor = Math.min(1, WORK_MAP_MOTION.maximumReleaseProjection / magnitude);
  return { x: raw.x * factor, y: raw.y * factor };
}

export function springPosition(start: WorkMapPoint, target: WorkMapPoint, initialVelocity: WorkMapPoint, elapsedSeconds: number): WorkMapPoint {
  const finiteCurrent = isFinitePoint(start) ? start : { x: 0, y: 0 };
  if (!isFinitePoint(target) || !isFinitePoint(initialVelocity) || !Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return finiteCurrent;
  const omega = 2 * Math.PI / WORK_MAP_MOTION.springResponseSeconds;
  const coordinate = (from: number, to: number, velocity: number) => {
    const displacement = from - to;
    return to + (displacement + (velocity + omega * displacement) * elapsedSeconds) * Math.exp(-omega * elapsedSeconds);
  };
  const result = { x: coordinate(start.x, target.x, initialVelocity.x), y: coordinate(start.y, target.y, initialVelocity.y) };
  return isFinitePoint(result) ? result : finiteCurrent;
}

/** Replaces corrupt transient layout coordinates with a finite origin before rendering or interaction. */
export function recoverFinitePositions(positions: WorkMapPositions, fallback: WorkMapPoint = { x: 0, y: 0 }): WorkMapPositions {
  const safeFallback = isFinitePoint(fallback) ? fallback : { x: 0, y: 0 };
  return Object.fromEntries(Object.entries(positions).map(([id, point]) => [id, isFinitePoint(point) ? point : safeFallback]));
}

function deterministicDirection(nodeID: string): WorkMapPoint {
  let checksum = 0;
  for (const character of nodeID) checksum = (Math.imul(checksum, 31) + character.charCodeAt(0)) | 0;
  const angle = ((checksum >>> 0) % 360) * Math.PI / 180;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}
