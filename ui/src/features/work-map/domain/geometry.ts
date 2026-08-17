export type WorkMapPoint = Readonly<{ x: number; y: number }>;
export type WorkMapViewport = Readonly<{ offset: WorkMapPoint; scale: number }>;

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
