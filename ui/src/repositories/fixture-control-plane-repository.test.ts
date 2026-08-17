import { describe, expect, it } from "vitest"

import { createShadowControlPlaneFixture } from "@/data/control-plane-fixtures"
import { FixtureControlPlaneRepository } from "./fixture-control-plane-repository"

describe("FixtureControlPlaneRepository", () => {
  it("selects a fresh validated shadow fixture and an empty event page", async () => {
    const repository = new FixtureControlPlaneRepository("factory_shadow")

    const first = await repository.loadSnapshot(new AbortController().signal)
    const second = await repository.loadSnapshot(new AbortController().signal)
    const events = await repository.events(first.cursor.sequence, new AbortController().signal)

    expect(first.source.kind).toBe("factory_shadow_fixture")
    expect(second).not.toBe(first)
    expect(events).toMatchObject({
      schema: "agentos.control-plane.events",
      after: 42,
      nextAfter: 42,
      events: [],
      hasMore: false,
    })
  })

  it("parses raw adapter values before exposing them", async () => {
    const repository = new FixtureControlPlaneRepository("factory_shadow", {
      snapshot: () => ({ ...createShadowControlPlaneFixture(), unexpected: true }),
      events: (after) => ({
        schema: "agentos.control-plane.events",
        version: 1,
        after,
        nextAfter: after,
        events: [],
        hasMore: false,
        gapDetected: false,
        reconnectRequired: false,
        unexpected: true,
      }),
    })

    await expect(repository.loadSnapshot(new AbortController().signal)).rejects.toThrow()
    await expect(repository.events(42, new AbortController().signal)).rejects.toThrow()
  })

  it("honours cancellation without choosing another data source", async () => {
    const controller = new AbortController()
    controller.abort()
    const repository = new FixtureControlPlaneRepository("work_map_budget")

    await expect(repository.loadSnapshot(controller.signal)).rejects.toMatchObject({ name: "AbortError" })
  })
})
