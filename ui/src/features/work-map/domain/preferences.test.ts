import { describe, expect, it } from "vitest";
import { DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES, WORK_MAP_PREFERENCES_KEY, loadWorkMapPreferences, saveWorkMapPreferences, type WorkMapStorage } from "./preferences";

const storage = (): WorkMapStorage & { values: Map<string, string> } => {
  const values = new Map<string, string>();
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } };
};

describe("Work Map presentation preferences", () => {
  it("round-trips only versioned presentation fields", () => {
    const target = storage();
    const preferences = { ...DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES, filter: { ...DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES.filter, query: "release", statuses: ["blocked"] as const }, constellationViewport: { offset: { x: 20, y: -5 }, scale: 1.25 }, projectViewports: { "project::a": { offset: { x: 3, y: 4 }, scale: 1 } }, pins: { "project-a::task-a": { x: 420, y: 180 } } };

    saveWorkMapPreferences(target, preferences);

    expect(loadWorkMapPreferences(target)).toEqual(preferences);
    expect(JSON.parse(target.values.get(WORK_MAP_PREFERENCES_KEY)!)).toEqual({ version: 1, ...preferences });
  });

  it("resets malformed or foreign-key storage without throwing", () => {
    const target = storage();
    target.values.set(WORK_MAP_PREFERENCES_KEY, '{"version":99}');

    expect(loadWorkMapPreferences(target)).toEqual(DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES);
    expect(loadWorkMapPreferences(target, "agentos.work-map.preferences.v2")).toEqual(DEFAULT_WORK_MAP_PRESENTATION_PREFERENCES);
  });
});
