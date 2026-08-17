import { describe, expect, it, vi } from "vitest"

import {
  parseControlPlaneEventPage,
  parseControlPlaneSnapshot,
  type ControlPlaneEventPageV1,
  type ControlPlaneSnapshotV1,
} from "@/domain/control-plane-v1"
import { createShadowControlPlaneFixture } from "@/data/control-plane-fixtures"
import type { ControlPlaneRepository } from "./control-centre-repository"
import { applyEventPage, ControlPlaneSession, type ControlPlaneSessionState } from "./control-plane-session"

function snapshot(sequence: number): ControlPlaneSnapshotV1 {
  const value = structuredClone(createShadowControlPlaneFixture())
  value.cursor.sequence = sequence
  return parseControlPlaneSnapshot(value)
}

function eventPage(after: number, sequences: readonly number[], extras: Partial<ControlPlaneEventPageV1> = {}): ControlPlaneEventPageV1 {
  return parseControlPlaneEventPage({
    schema: "agentos.control-plane.events",
    version: 1,
    after,
    nextAfter: sequences.at(-1) ?? after,
    events: sequences.map(sequence => ({
      sequence,
      occurredAt: "2026-08-17T12:00:00.000Z",
      kind: "projection_invalidated",
    })),
    hasMore: false,
    gapDetected: sequences.some((sequence, index) => sequence !== after + index + 1),
    reconnectRequired: sequences.some((sequence, index) => sequence !== after + index + 1),
    ...extras,
  })
}

function repository({
  snapshots = [snapshot(42)],
  pages = [eventPage(42, [])],
}: {
  snapshots?: Array<ControlPlaneSnapshotV1 | Error>
  pages?: Array<ControlPlaneEventPageV1 | Error | unknown>
} = {}): ControlPlaneRepository {
  return {
    loadSnapshot: vi.fn(async () => {
      const next = snapshots.shift() ?? snapshots.at(-1) ?? snapshot(42)
      if (next instanceof Error) throw next
      return next
    }),
    events: vi.fn(async () => {
      const next = pages.shift() ?? pages.at(-1) ?? eventPage(42, [])
      if (next instanceof Error) throw next
      return next as ControlPlaneEventPageV1
    }),
  }
}

describe("applyEventPage", () => {
  it("ignores an old duplicate page without disturbing confirmed progress", () => {
    const confirmed = { snapshot: snapshot(42), confirmedSequence: 42 }
    const duplicatePage = eventPage(41, [42])

    expect(applyEventPage(confirmed, duplicatePage)).toEqual({
      status: "loaded",
      confirmedSequence: 42,
      reconnectRequired: false,
      invalidationSequence: null,
    })
  })

  it("reconciles a genuine missing sequence after discarding old progress", () => {
    const confirmed = { snapshot: snapshot(42), confirmedSequence: 42 }
    const gapPage = eventPage(42, [44])

    expect(applyEventPage(confirmed, gapPage)).toMatchObject({
      status: "reconciling",
      reconnectRequired: true,
      confirmedSequence: 42,
    })
  })

  it.each([
    ["a future empty page", eventPage(43, [])],
    ["a future page with old-looking progress", eventPage(100, [43])],
    ["a parser-valid gap/reconnect page", eventPage(41, [43])],
  ])("rejects %s before accepting progress", (_label, page) => {
    const confirmed = { snapshot: snapshot(42), confirmedSequence: 42 }

    expect(applyEventPage(confirmed, page)).toEqual({
      status: "reconciling",
      confirmedSequence: 42,
      reconnectRequired: true,
      invalidationSequence: null,
    })
  })
})

describe("ControlPlaneSession", () => {
  it("loads a confirmed snapshot", async () => {
    const session = new ControlPlaneSession(repository())

    await session.load()

    expect(session.state).toMatchObject({ status: "loaded", confirmedSequence: 42 })
  })

  it("keeps the exact confirmed snapshot loaded for a duplicate-only event page", async () => {
    const confirmed = snapshot(42)
    const session = new ControlPlaneSession(repository({
      snapshots: [confirmed],
      pages: [eventPage(41, [42])],
    }))

    await session.load()

    expect(session.state).toMatchObject({
      status: "loaded",
      snapshot: confirmed,
      confirmedSequence: 42,
      reconnectRequired: false,
    })
  })

  it("does not replace an existing confirmed snapshot at the same cursor for a duplicate-only retry page", async () => {
    const confirmed = snapshot(42)
    const candidate = snapshot(42)
    const session = new ControlPlaneSession(repository({
      snapshots: [confirmed, candidate],
      pages: [eventPage(42, []), eventPage(41, [42])],
    }))

    await session.load()
    const firstConfirmed = session.state.snapshot
    await session.retry()

    expect(session.state).toMatchObject({ status: "loaded", confirmedSequence: 42, reconnectRequired: false })
    expect(session.state.snapshot).toBe(firstConfirmed)
  })

  it("confirms a newer candidate when its retry page is empty after the candidate cursor", async () => {
    const session = new ControlPlaneSession(repository({
      snapshots: [snapshot(42), snapshot(43)],
      pages: [eventPage(42, []), eventPage(43, [])],
    }))

    await session.load()
    const firstConfirmed = session.state.snapshot
    await session.retry()

    expect(session.state).toMatchObject({ status: "loaded", confirmedSequence: 43, reconnectRequired: false })
    expect(session.state.snapshot).not.toBe(firstConfirmed)
  })

  it("does not advance when a newer candidate has an invalid page after its cursor", async () => {
    const confirmed = snapshot(42)
    const session = new ControlPlaneSession(repository({
      snapshots: [confirmed, snapshot(43)],
      pages: [eventPage(42, []), eventPage(43, [45])],
    }))

    await session.load()
    await session.retry()

    expect(session.state).toMatchObject({
      status: "reconciling",
      snapshot: confirmed,
      confirmedSequence: 42,
      reconnectRequired: true,
      reason: "event_progress_invalid",
    })
  })

  it("reloads coherently at or beyond an invalidation observed from the confirmed cursor", async () => {
    const confirmed = snapshot(42)
    const refreshed = snapshot(43)
    const source = repository({
      snapshots: [confirmed, snapshot(43), refreshed],
      pages: [eventPage(42, []), eventPage(42, [43])],
    })
    const session = new ControlPlaneSession(source)

    await session.load()
    await session.retry()

    expect(source.loadSnapshot).toHaveBeenCalledTimes(3)
    expect(session.state).toMatchObject({ status: "loaded", snapshot: refreshed, confirmedSequence: 43 })
  })

  it("does not publish a newer candidate when its page is older than the candidate cursor", async () => {
    const confirmed = snapshot(42)
    const candidate = snapshot(43)
    const session = new ControlPlaneSession(repository({
      snapshots: [confirmed, candidate],
      pages: [eventPage(42, []), eventPage(42, [])],
    }))

    await session.load()
    await session.retry()

    expect(session.state).toMatchObject({ status: "loaded", snapshot: confirmed, confirmedSequence: 42 })
  })

  it("exposes an immutable confirmed state to consumers", async () => {
    const session = new ControlPlaneSession(repository())

    await session.load()

    expect(Object.isFrozen(session.state)).toBe(true)
    expect(Object.isFrozen(session.state.snapshot)).toBe(true)
    expect(Object.isFrozen(session.state.snapshot?.workMap.nodes)).toBe(true)
  })

  it("notifies subscribers after each immutable state transition and never after disposal", async () => {
    const session = new ControlPlaneSession(repository())
    const states: ControlPlaneSessionState[] = []
    const unsubscribe = session.subscribe(() => states.push(session.state))

    await session.load()
    session.dispose()
    await session.retry()
    unsubscribe()

    expect(states.map(state => state.status)).toEqual(["loading", "loaded"])
    expect(states.every(Object.isFrozen)).toBe(true)
  })

  it("reloads once for a contiguous invalidation page and advances only to its refreshed cursor", async () => {
    const source = repository({
      snapshots: [snapshot(42), snapshot(44)],
      pages: [eventPage(42, [43, 44]), eventPage(44, [])],
    })
    const session = new ControlPlaneSession(source)

    await session.load()

    expect(source.loadSnapshot).toHaveBeenCalledTimes(2)
    expect(session.state).toMatchObject({ status: "loaded", confirmedSequence: 44 })
  })

  it("fails closed when the first refreshed snapshot is behind the invalidation cursor", async () => {
    const session = new ControlPlaneSession(repository({
      snapshots: [snapshot(42), snapshot(42)],
      pages: [eventPage(42, [43])],
    }))

    await session.load()

    expect(session.state).toMatchObject({
      status: "failed",
      snapshot: null,
    })
  })

  it("fails closed without confirming a first snapshot when its event page is invalid", async () => {
    const session = new ControlPlaneSession(repository({
      snapshots: [snapshot(42)],
      pages: [{ schema: "agentos.control-plane.events", version: 1, events: [] }],
    }))

    await session.load()

    expect(session.state).toMatchObject({ status: "failed", snapshot: null })
  })

  it("keeps the prior confirmed snapshot when a newer retry receives a gapped event page", async () => {
    const confirmed = snapshot(42)
    const session = new ControlPlaneSession(repository({
      snapshots: [confirmed, snapshot(43)],
      pages: [eventPage(42, []), eventPage(43, [45])],
    }))

    await session.load()
    await session.retry()

    expect(session.state).toMatchObject({
      status: "reconciling",
      snapshot: confirmed,
      confirmedSequence: 42,
      reconnectRequired: true,
    })
  })

  it("moves to failed with no snapshot when its first load fails", async () => {
    const session = new ControlPlaneSession(repository({ snapshots: [new Error("repository unavailable")] }))

    await session.load()

    expect(session.state).toMatchObject({ status: "failed", snapshot: null })
  })

  it("preserves a confirmed snapshot when a subsequent retry fails", async () => {
    const confirmed = snapshot(42)
    const session = new ControlPlaneSession(repository({
      snapshots: [confirmed, snapshot(42)],
      pages: [eventPage(42, []), new Error("event stream unavailable")],
    }))

    await session.load()
    await session.retry()

    expect(session.state).toMatchObject({ status: "stale", snapshot: confirmed, confirmedSequence: 42 })
  })

  it("retries a stale session through its assigned repository without fixture substitution", async () => {
    const source = repository({
      snapshots: [new Error("repository unavailable"), snapshot(42)],
      pages: [eventPage(42, [])],
    })
    const session = new ControlPlaneSession(source)

    await session.load()
    await session.retry()

    expect(session.state).toMatchObject({ status: "loaded", snapshot: snapshot(42) })
    expect(source.loadSnapshot).toHaveBeenCalledTimes(2)
  })

  it("ignores completion after disposal instead of reporting an error", async () => {
    let resolveSnapshot: ((value: ControlPlaneSnapshotV1) => void) | undefined
    const source: ControlPlaneRepository = {
      loadSnapshot: () => new Promise(resolve => { resolveSnapshot = resolve }),
      events: async after => eventPage(after, []),
    }
    const session = new ControlPlaneSession(source)

    const loading = session.load()
    session.dispose()
    resolveSnapshot?.(snapshot(42))
    await loading

    expect(session.state).toMatchObject({ status: "loading", snapshot: null })
  })
})
