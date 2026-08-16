import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("factory configuration", () => {
  const base = {
    FACTORY_MODE: "shadow",
    FACTORY_CAPACITY: "3",
    DATABASE_URL: "postgres://agentos:agentos@127.0.0.1:55432/agentos",
    TEMPORAL_ADDRESS: "127.0.0.1:57233",
    LINEAR_TEAM_ID: "team-filecopia",
  };

  it("accepts shadow mode with bounded capacity", () => {
    const config = loadConfig(base);
    expect(config.mode).toBe("shadow");
    expect(config.capacity).toBe(3);
  });

  it.each(["live", "canary", "production"])("rejects %s mode", (mode) => {
    expect(() => loadConfig({ ...base, FACTORY_MODE: mode })).toThrow(/shadow/);
  });
});
