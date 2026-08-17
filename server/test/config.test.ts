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

  it("keeps the control-plane read channel disabled by default", () => {
    expect(loadConfig(base)).toMatchObject({
      host: "127.0.0.1",
      exposeControlPlane: false,
    });
  });

  it("permits read exposure only with the exact loopback development gate", () => {
    expect(loadConfig({
      ...base,
      HOST: "127.0.0.1",
      AGENTOS_LOCAL_READ_EXPOSURE: "unsafe_loopback_dev",
    })).toMatchObject({
      host: "127.0.0.1",
      exposeControlPlane: true,
    });

    expect(() => loadConfig({
      ...base,
      HOST: "0.0.0.0",
      AGENTOS_LOCAL_READ_EXPOSURE: "unsafe_loopback_dev",
    })).toThrow(/127\.0\.0\.1/);
  });

  it("rejects approximate exposure opt-ins", () => {
    expect(() => loadConfig({
      ...base,
      AGENTOS_LOCAL_READ_EXPOSURE: "unsafe_loopback",
    })).toThrow(/unsafe_loopback_dev/);
  });
});
