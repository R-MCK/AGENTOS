export type WorkMapPoint = Readonly<{ x: number; y: number }>;
export type WorkMapViewport = Readonly<{ offset: WorkMapPoint; scale: number }>;
export type WorkMapSize = Readonly<{ width: number; height: number }>;
export type WorkMapRect = Readonly<{ left: number; right: number; top: number; bottom: number }>;

export const WORK_MAP_MOTION = {
  dragThreshold: 8,
  minScale: 0.35,
  maxScale: 2.5,
  neighbourMaximumStep: 24,
  maximumReleaseProjection: 240,
  springResponseSeconds: 0.35,
  springDampingRatio: 1,
} as const;

export const DEFAULT_WORK_MAP_VIEWPORT: WorkMapViewport = { offset: { x: 0, y: 0 }, scale: 1 };
export const WORK_MAP_NODE_SIZE: WorkMapSize = { width: 184, height: 146 };
export const WORK_MAP_FRAME_PADDING = 8;

export function canvasSizeForViewport(viewport: WorkMapSize, scale: number): WorkMapSize {
  const safeScale = normaliseViewport({ offset: { x: 0, y: 0 }, scale }).scale;
  return { width: Math.max(1, Math.round(viewport.width / safeScale)), height: Math.max(1, Math.round(viewport.height / safeScale)) };
}

export function nodeScreenBounds(position: WorkMapPoint, stage: WorkMapSize, viewport: WorkMapViewport, nodeSize: WorkMapSize = WORK_MAP_NODE_SIZE): WorkMapRect {
  const safeViewport = normaliseViewport(viewport);
  const centerX = stage.width / 2 + safeViewport.offset.x + position.x * safeViewport.scale;
  const centerY = stage.height / 2 + safeViewport.offset.y + position.y * safeViewport.scale;
  const width = nodeSize.width * safeViewport.scale;
  const height = nodeSize.height * safeViewport.scale;
  return { left: centerX - width / 2, right: centerX + width / 2, top: centerY - height / 2, bottom: centerY + height / 2 };
}

export function intersectsViewport(bounds: WorkMapRect, viewport: WorkMapSize): boolean {
  return bounds.right > 0 && bounds.left < viewport.width && bounds.bottom > 0 && bounds.top < viewport.height;
}

export function fitViewportToPositions(positions: Readonly<Record<string, WorkMapPoint>>, stage: WorkMapSize, padding = WORK_MAP_FRAME_PADDING): WorkMapViewport {
  const points = Object.values(positions).filter(isFinitePoint);
  if (!points.length || stage.width <= 1 || stage.height <= 1) return { offset: { x: 0, y: 0 }, scale: WORK_MAP_MOTION.minScale };
  const minX = Math.min(...points.map(point => point.x)) - WORK_MAP_NODE_SIZE.width / 2;
  const maxX = Math.max(...points.map(point => point.x)) + WORK_MAP_NODE_SIZE.width / 2;
  const minY = Math.min(...points.map(point => point.y)) - WORK_MAP_NODE_SIZE.height / 2;
  const maxY = Math.max(...points.map(point => point.y)) + WORK_MAP_NODE_SIZE.height / 2;
  const scale = Math.min((stage.width - padding * 2) / (maxX - minX), (stage.height - padding * 2) / (maxY - minY));
  const safe = normaliseViewport({ offset: { x: 0, y: 0 }, scale });
  return { offset: { x: -(minX + maxX) * safe.scale / 2, y: -(minY + maxY) * safe.scale / 2 }, scale: safe.scale };
}

export function isFinitePoint(point: WorkMapPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

export function normaliseViewport(viewport: WorkMapViewport): WorkMapViewport {
  if (!isFinitePoint(viewport.offset) || !Number.isFinite(viewport.scale) || viewport.scale <= 0) return DEFAULT_WORK_MAP_VIEWPORT;
  return {
    offset: viewport.offset,
    scale: Math.min(WORK_MAP_MOTION.maxScale, Math.max(WORK_MAP_MOTION.minScale, viewport.scale)),
  };
}

/** The sole conversion from DOM client coordinates to scene coordinates. */
export function scenePointFromClient(clientPoint: WorkMapPoint, viewport: WorkMapViewport): WorkMapPoint {
  const safeViewport = normaliseViewport(viewport);
  if (!isFinitePoint(clientPoint)) return { x: 0, y: 0 };
  return {
    x: (clientPoint.x - safeViewport.offset.x) / safeViewport.scale,
    y: (clientPoint.y - safeViewport.offset.y) / safeViewport.scale,
  };
}

export function viewportAfterPan(viewport: WorkMapViewport, clientTranslation: WorkMapPoint): WorkMapViewport {
  const safeViewport = normaliseViewport(viewport);
  if (!isFinitePoint(clientTranslation)) return safeViewport;
  return { offset: { x: safeViewport.offset.x + clientTranslation.x, y: safeViewport.offset.y + clientTranslation.y }, scale: safeViewport.scale };
}

export function viewportAfterZoom(viewport: WorkMapViewport, factor: number, clientAnchor: WorkMapPoint): WorkMapViewport {
  const safeViewport = normaliseViewport(viewport);
  if (!Number.isFinite(factor) || factor <= 0 || !isFinitePoint(clientAnchor)) return safeViewport;
  const sceneAnchor = scenePointFromClient(clientAnchor, safeViewport);
  const scale = Math.min(WORK_MAP_MOTION.maxScale, Math.max(WORK_MAP_MOTION.minScale, safeViewport.scale * factor));
  return { offset: { x: clientAnchor.x - sceneAnchor.x * scale, y: clientAnchor.y - sceneAnchor.y * scale }, scale };
}

export function classifyDrag(clientTranslation: WorkMapPoint): "click" | "drag" {
  return isFinitePoint(clientTranslation) && Math.hypot(clientTranslation.x, clientTranslation.y) >= WORK_MAP_MOTION.dragThreshold ? "drag" : "click";
}
