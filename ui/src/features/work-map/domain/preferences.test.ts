import { describe, expect, it } from "vitest";
import { DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES, WORK_MAP_PREFERENCES_KEY, loadWorkMapPreferences, saveWorkMapPreferences, type WorkMapStorage } from "./preferences";

const storage = (): WorkMapStorage & { values: Map<string, string> } => {
  const values = new Map<string, string>();
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } };
};

describe("Work Map presentation preferences", () => {
  it("migrates an otherwise-valid legacy v1 filter by adding null scope fields", () => {
    const target = storage();
    target.values.set(WORK_MAP_PREFERENCES_KEY, '{"version":1,"filter":{"timeRange":"7d","query":"release","statuses":["blocked","waiting"],"kinds":["task_run","gate"]},"constellationViewport":{"offset":{"x":20,"y":-5},"scale":1.25},"projectViewports":{"project::a":{"offset":{"x":3,"y":4},"scale":1}},"pins":{"project-a::task-a":{"x":420,"y":180}}}');

    expect(loadWorkMapPreferences(target)).toEqual({
      filter: { timeRange: "7d", query: "release", statuses: ["blocked", "waiting"], kinds: ["task_run", "gate"], projectID: null, taskID: null, agentID: null, runnerID: null, gateID: null },
      constellationViewport: { offset: { x: 20, y: -5 }, scale: 1.25 },
      projectViewports: { "project::a": { offset: { x: 3, y: 4 }, scale: 1 } },
      pins: { "project-a::task-a": { x: 420, y: 180 } },
    });
  });

  it("round-trips only versioned presentation fields", () => {
    const target = storage();
    const preferences = { ...DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES, filter: { ...DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES.filter, query: "release", statuses: ["blocked"] as const, projectID: "project-a", taskID: "task-a", agentID: "agent-a", runnerID: "runner-a", gateID: "gate-a" }, constellationViewport: { offset: { x: 20, y: -5 }, scale: 1.25 }, projectViewports: { "project::a": { offset: { x: 3, y: 4 }, scale: 1 } }, pins: { "project-a::task-a": { x: 420, y: 180 } } };

    saveWorkMapPreferences(target, preferences);

    expect(loadWorkMapPreferences(target)).toEqual(preferences);
    expect(JSON.parse(target.values.get(WORK_MAP_PREFERENCES_KEY)!)).toEqual({ version: 1, ...preferences });
  });

  it("resets malformed JSON, malformed values, and foreign-key storage without throwing", () => {
    const target = storage();
    target.values.set(WORK_MAP_PREFERENCES_KEY, "not-json");

    expect(loadWorkMapPreferences(target)).toEqual(DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES);
    expect(loadWorkMapPreferences(target, "agentos.work-map.preferences.v2")).toEqual(DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES);
    target.values.set(WORK_MAP_PREFERENCES_KEY, '{"version":1,"filter":{"timeRange":"live","query":"","statuses":[],"kinds":[],"projectID":42,"taskID":null,"agentID":null,"runnerID":null,"gateID":null},"constellationViewport":{"offset":{"x":0,"y":0},"scale":1},"projectViewports":{},"pins":{}}');
    expect(loadWorkMapPreferences(target)).toEqual(DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES);
    target.values.set(WORK_MAP_PREFERENCES_KEY, '{"version":1,"filter":{"timeRange":"live","query":"","statuses":[],"kinds":[],"projectID":"unsafe identifier","taskID":null,"agentID":null,"runnerID":null,"gateID":null},"constellationViewport":{"offset":{"x":0,"y":0},"scale":1},"projectViewports":{},"pins":{}}');
    expect(loadWorkMapPreferences(target)).toEqual(DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES);
  });

  it("rejects non-finite viewport and pin values, and contains storage exceptions", () => {
    const target = storage();
    const invalidViewport = { ...DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES, constellationViewport: { offset: { x: 0, y: 0 }, scale: Infinity } };
    const invalidPin = { ...DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES, pins: { "project-a::task-a": { x: Number.NaN, y: 1 } } };
    const throwingStorage: WorkMapStorage = { getItem: () => { throw new Error("unavailable"); }, setItem: () => { throw new Error("unavailable"); } };

    saveWorkMapPreferences(target, invalidViewport);
    saveWorkMapPreferences(target, invalidPin);
    expect(target.values.size).toBe(0);
    expect(() => loadWorkMapPreferences(throwingStorage)).not.toThrow();
    expect(loadWorkMapPreferences(throwingStorage)).toEqual(DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES);
    expect(() => saveWorkMapPreferences(throwingStorage, DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES)).not.toThrow();
  });
});
