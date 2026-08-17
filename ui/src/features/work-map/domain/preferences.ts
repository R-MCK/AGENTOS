import type { WorkMapNodeKind, WorkMapNodeStatus } from "./graph";
import { DEFAULT_WORK_MAP_VIEWPORT, isFinitePoint, normaliseViewport, type WorkMapPoint, type WorkMapViewport } from "./geometry";
import type { WorkMapTimeRange } from "./projection";

export const WORK_MAP_PREFERENCES_KEY = "agentos.work-map.preferences.v1";
const PREFERENCES_VERSION = 1;

export type WorkMapStorage = Readonly<{ getItem(key: string): string | null; setItem(key: string, value: string): void }>;
export type WorkMapPresentationFilter = Readonly<{ timeRange: WorkMapTimeRange; query: string; statuses: readonly WorkMapNodeStatus[]; kinds: readonly WorkMapNodeKind[]; projectID: string | null; taskID: string | null; agentID: string | null; runnerID: string | null; gateID: string | null }>;
export type WorkMapPresentationPreferences = Readonly<{ filter: WorkMapPresentationFilter; constellationViewport: WorkMapViewport; projectViewports: Readonly<Record<string, WorkMapViewport>>; pins: Readonly<Record<string, WorkMapPoint>> }>;

export const DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES: WorkMapPresentationPreferences = {
  filter: { timeRange: "live", query: "", statuses: [], kinds: [], projectID: null, taskID: null, agentID: null, runnerID: null, gateID: null },
  constellationViewport: DEFAULT_WORK_MAP_VIEWPORT,
  projectViewports: {},
  pins: {},
};

const timeRanges = new Set<WorkMapTimeRange>(["live", "24h", "7d", "30d", "all"]);
const statuses = new Set<WorkMapNodeStatus>(["running", "waiting", "blocked", "passed", "failed", "completed", "unknown", "restricted"]);
const kinds = new Set<WorkMapNodeKind>(["project", "shadow_ticket", "task_run", "agent_attempt", "gate", "artifact", "runner", "human_input", "history_group", "overflow_group"]);
const plainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const safeIdentifier = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9._:-]{1,500}$/.test(value);
const nullableSafeIdentifier = (value: unknown): value is string | null => value === null || safeIdentifier(value);

export function loadWorkMapPreferences(storage: WorkMapStorage, key = WORK_MAP_PREFERENCES_KEY): WorkMapPresentationPreferences {
  if (key !== WORK_MAP_PREFERENCES_KEY) return DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES;
  try {
    const raw: unknown = JSON.parse(storage.getItem(key) ?? "null");
    return parsePreferences(raw) ?? DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES;
  } catch {
    return DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES;
  }
}

export function saveWorkMapPreferences(storage: WorkMapStorage, preferences: WorkMapPresentationPreferences): void {
  const parsed = parsePreferences({ version: PREFERENCES_VERSION, ...preferences });
  if (!parsed) return;
  try {
    storage.setItem(WORK_MAP_PREFERENCES_KEY, JSON.stringify({ version: PREFERENCES_VERSION, ...parsed }));
  } catch {
    // Presentation storage is best-effort and must never affect canonical state.
  }
}

function parsePreferences(raw: unknown): WorkMapPresentationPreferences | null {
  if (!plainObject(raw) || raw.version !== PREFERENCES_VERSION || !plainObject(raw.filter) || !plainObject(raw.constellationViewport) || !plainObject(raw.projectViewports) || !plainObject(raw.pins)) return null;
  const filter = raw.filter;
  const projectID = legacyNullableScope(filter.projectID);
  const taskID = legacyNullableScope(filter.taskID);
  const agentID = legacyNullableScope(filter.agentID);
  const runnerID = legacyNullableScope(filter.runnerID);
  const gateID = legacyNullableScope(filter.gateID);
  if (!timeRanges.has(filter.timeRange as WorkMapTimeRange) || typeof filter.query !== "string" || filter.query.length > 500 || !validArray(filter.statuses, statuses) || !validArray(filter.kinds, kinds) || projectID === undefined || taskID === undefined || agentID === undefined || runnerID === undefined || gateID === undefined) return null;
  const constellationViewport = parseViewport(raw.constellationViewport);
  if (!constellationViewport) return null;
  const projectViewports: Record<string, WorkMapViewport> = {};
  for (const [sceneKey, viewport] of Object.entries(raw.projectViewports)) {
    if (!sceneKey.startsWith("project::") || sceneKey.length > 600) return null;
    if (!plainObject(viewport)) return null;
    const parsed = parseViewport(viewport);
    if (!parsed) return null;
    projectViewports[sceneKey] = parsed;
  }
  const pins: Record<string, WorkMapPoint> = {};
  for (const [pinKey, point] of Object.entries(raw.pins)) {
    if (!pinKey.includes("::") || pinKey.length > 1_000 || !plainObject(point) || typeof point.x !== "number" || typeof point.y !== "number") return null;
    const safePoint: WorkMapPoint = { x: point.x, y: point.y };
    if (!isFinitePoint(safePoint)) return null;
    pins[pinKey] = safePoint;
  }
  return { filter: { timeRange: filter.timeRange as WorkMapTimeRange, query: filter.query, statuses: [...filter.statuses] as WorkMapNodeStatus[], kinds: [...filter.kinds] as WorkMapNodeKind[], projectID, taskID, agentID, runnerID, gateID }, constellationViewport, projectViewports, pins };
}

/** Missing scope fields are the exact original v1 wire shape; supplied malformed values remain invalid. */
function legacyNullableScope(value: unknown): string | null | undefined {
  if (value === undefined) return null;
  return nullableSafeIdentifier(value) ? value : undefined;
}

function validArray<T extends string>(value: unknown, allowed: ReadonlySet<T>): value is readonly T[] {
  return Array.isArray(value) && value.every(item => typeof item === "string" && allowed.has(item as T));
}

function parseViewport(value: Record<string, unknown>): WorkMapViewport | null {
  if (!plainObject(value.offset) || typeof value.offset.x !== "number" || typeof value.offset.y !== "number" || typeof value.scale !== "number") return null;
  const viewport = { offset: { x: value.offset.x, y: value.offset.y }, scale: value.scale };
  return isFinitePoint(viewport.offset) && Number.isFinite(viewport.scale) && viewport.scale > 0 ? normaliseViewport(viewport) : null;
}
