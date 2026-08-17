import { describe, expect, it } from "vitest";
import { createApp } from "../../src/http/app.js";
import type { ControlPlaneEvent } from "../../src/domain/factory-records.js";
import { isoTimestamp } from "../../src/domain/ids.js";
import type { ControlPlaneProjectionSource, FactorySnapshotRead, FactoryStore } from "../../src/store/factory-store.js";

const SOURCE: ControlPlaneProjectionSource = {
  sourcePoll: null,
  completeSourcePoll: null,
  evaluation: null,
  rows: [],
  openEpisodeCount: 0,
  asOfSequence: 5,
};

describe("gated control-plane V1 HTTP API", () => {
  it("does not register control-plane routes unless explicitly enabled", async () => {
    const app = createApp({ store: memoryStore(), exposeControlPlane: false });

    for (const url of ["/v1/control-plane/snapshot", "/v1/control-plane/events"]) {
      expect(app.hasRoute({ method: "GET", url })).toBe(false);
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(404);
    }
    await app.close();
  });

  it("registers each control-plane route as GET-only when local inspection is enabled", async () => {
    const app = createApp({ store: memoryStore(), exposeControlPlane: true });

    for (const url of ["/v1/control-plane/snapshot", "/v1/control-plane/events"]) {
      expect(app.hasRoute({ method: "GET", url })).toBe(true);
      for (const method of ["HEAD", "POST", "PUT", "PATCH", "DELETE"] as const) {
        expect((await app.inject({ method, url })).statusCode).toBe(404);
      }
    }
    await app.close();
  });

  it("serves a bounded no-store V1 snapshot through GET only", async () => {
    const app = createApp({
      store: memoryStore(),
      exposeControlPlane: true,
      now: () => isoTimestamp("2026-08-17T10:00:00.000Z"),
    });

    const response = await app.inject({ method: "GET", url: "/v1/control-plane/snapshot" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toMatch(/^application\/vnd\.agentos\.control-plane\+json;\s*v="?1"?/);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.json()).toMatchObject({
      schema: "agentos.control-plane",
      version: 1,
      cursor: { sequence: 5 },
    });
    expect((await app.inject({ method: "POST", url: "/v1/control-plane/snapshot" })).statusCode).toBe(404);
    await app.close();
  });

  it("rejects an explicitly unsupported control-plane vendor version", async () => {
    const app = createApp({ store: memoryStore(), exposeControlPlane: true });

    const response = await app.inject({
      method: "GET",
      url: "/v1/control-plane/snapshot",
      headers: { accept: "application/vnd.agentos.control-plane+json;v=2" },
    });

    expect(response.statusCode).toBe(406);
    await app.close();
  });

  it("normalizes vendor Accept media types and parameters without rejecting ordinary clients", async () => {
    const app = createApp({ store: memoryStore(), exposeControlPlane: true });

    const unsupported = await app.inject({
      method: "GET",
      url: "/v1/control-plane/snapshot",
      headers: { accept: " application/json, APPLICATION/VND.AGENTOS.CONTROL-PLANE+JSON ; V = \"2\" " },
    });
    const supported = await app.inject({
      method: "GET",
      url: "/v1/control-plane/snapshot",
      headers: { accept: " APPLICATION/VND.AGENTOS.CONTROL-PLANE+JSON ; V = \"1\" " },
    });
    const wildcard = await app.inject({
      method: "GET",
      url: "/v1/control-plane/snapshot",
      headers: { accept: "*/*" },
    });

    expect(unsupported.statusCode).toBe(406);
    expect(supported.statusCode).toBe(200);
    expect(wildcard.statusCode).toBe(200);
    await app.close();
  });

  it("maps canonical events to ordered opaque invalidations and detects gaps", async () => {
    const secret = "private-event-payload";
    const app = createApp({
      store: memoryStore([
        event(2, secret),
        event(2, secret),
        event(4, secret),
        event(5, secret),
      ]),
      exposeControlPlane: true,
    });

    const response = await app.inject({ method: "GET", url: "/v1/control-plane/events?after=1&limit=3" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toMatch(/^application\/vnd\.agentos\.control-plane\+json;\s*v="?1"?/);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toMatchObject({
      schema: "agentos.control-plane.events",
      version: 1,
      after: 1,
      nextAfter: 5,
      gapDetected: true,
      reconnectRequired: true,
      events: [
        { sequence: 2, kind: "projection_invalidated" },
        { sequence: 4, kind: "projection_invalidated" },
        { sequence: 5, kind: "projection_invalidated" },
      ],
    });
    expect(JSON.stringify(response.json())).not.toContain(secret);
    expect(response.json().events.every((item: { sequence: number }) => item.sequence > 1)).toBe(true);
    await app.close();
  });

  it("scans past duplicate raw events before deciding event-page completeness", async () => {
    const store = memoryStore([event(1, "payload"), event(1, "payload"), event(2, "payload"), event(3, "payload")]);
    const app = createApp({
      store,
      exposeControlPlane: true,
    });

    const response = await app.inject({ method: "GET", url: "/v1/control-plane/events?limit=2" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      events: [{ sequence: 1 }, { sequence: 2 }],
      nextAfter: 2,
      hasMore: true,
      gapDetected: false,
    });
    expect(store.eventReadLimits).toEqual([3, 3]);
    await app.close();
  });

  it("enforces event cursor and page bounds while preserving factory compatibility", async () => {
    const events = Array.from({ length: 251 }, (_, index) => event(index + 1, "payload"));
    const app = createApp({ store: memoryStore(events), exposeControlPlane: true });

    for (const url of [
      "/v1/control-plane/events?after=-1",
      "/v1/control-plane/events?after=1.5",
      "/v1/control-plane/events?limit=0",
      "/v1/control-plane/events?limit=251",
    ]) {
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(400);
    }

    const page = await app.inject({ method: "GET", url: "/v1/control-plane/events?limit=250" });
    expect(page.statusCode).toBe(200);
    expect(page.json().events).toHaveLength(250);
    expect(page.json()).toMatchObject({ hasMore: true });
    expect((await app.inject({ method: "GET", url: "/v1/factory/snapshot" })).statusCode).toBe(200);
    await app.close();
  });
});

type MemoryStore = FactoryStore & Readonly<{ eventReadLimits: number[] }>;

function memoryStore(events: readonly ControlPlaneEvent[] = []): MemoryStore {
  const eventReadLimits: number[] = [];
  return {
    readControlPlaneSource: async () => SOURCE,
    eventsAfter: async (after: number, limit = 251) => {
      eventReadLimits.push(limit);
      return events.filter(event => event.sequence > after).slice(0, limit);
    },
    readSnapshot: async (): Promise<FactorySnapshotRead> => ({
      evaluation: null,
      decisions: [],
      openEpisodeCount: 0,
      lastSequence: events.at(-1)?.sequence ?? 0,
    }),
    openEpisodeCount: async () => 0,
    eventReadLimits,
  } as unknown as MemoryStore;
}

function event(sequence: number, payload: string): ControlPlaneEvent {
  return {
    id: `event-${sequence}` as never,
    sequence,
    occurredAt: isoTimestamp(`2026-08-17T10:${String(Math.floor(sequence / 60)).padStart(2, "0")}:${String(sequence % 60).padStart(2, "0")}.000Z`),
    kind: "canonical_recorded",
    aggregateType: "factory",
    aggregateID: "private-aggregate-id",
    payload: { payload },
    payloadDigest: "private-payload-digest",
  };
}
