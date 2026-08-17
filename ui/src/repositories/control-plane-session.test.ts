import { describe, expect, it, vi } from "vitest"

import {
  parseControlPlaneEventPage,
  parseControlPlaneSnapshot,
  type ControlPlaneEventPageV1,
  type ControlPlaneSnapshotV1,
} from "@/domain/control-plane-v1"
import { createShadowControlPlaneFixture } from "@/data/control-plane-fixtures"
import type { ControlPlaneRepository } from "./control-centre-repository"
import { applyEventPage, ControlPlaneSession } from "./control-plane-session"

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
  it("retains the confirmed cursor for duplicate and gapped progress", () => {
    const confirmed = { snapshot: snapshot(42), confirmedSequence: 42 }
    const duplicatePage = eventPage(41, [42])
    const gapPage = eventPage(42, [44])

    expect(applyEventPage(confirmed, duplicatePage).confirmedSequence).toBe(42)
    expect(applyEventPage(confirmed, gapPage)).toMatchObject({
      status: "reconciling",
      reconnectRequired: true,
      confirmedSequence: 42,
    })
  })
})

describe("ControlPlaneSession", () => {
  it("loads a confirmed snapshot", async () => {
    const session = new ControlPlaneSession(repository())

    await session.load()

    expect(session.state).toMatchObject({ status: "loaded", confirmedSequence: 42 })
  })

  it("exposes an immutable confirmed state to consumers", async () => {
    const session = new ControlPlaneSession(repository())

    await session.load()

    expect(Object.isFrozen(session.state)).toBe(true)
    expect(Object.isFrozen(session.state.snapshot)).toBe(true)
    expect(Object.isFrozen(session.state.snapshot?.workMap.nodes)).toBe(true)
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

  it("refuses a refreshed snapshot behind the invalidation cursor and preserves the last confirmed snapshot", async () => {
    const confirmed = snapshot(42)
    const session = new ControlPlaneSession(repository({
      snapshots: [confirmed, snapshot(42)],
      pages: [eventPage(42, [43])],
    }))

    await session.load()

    expect(session.state).toMatchObject({
      status: "stale",
      snapshot: confirmed,
      confirmedSequence: 42,
      reason: "snapshot_behind_cursor",
    })
  })

  it("moves to stale rather than replacing a confirmed snapshot when event progress is invalid", async () => {
    const confirmed = snapshot(42)
    const session = new ControlPlaneSession(repository({
      snapshots: [confirmed],
      pages: [{ schema: "agentos.control-plane.events", version: 1, events: [] }],
    }))

    await session.load()

    expect(session.state).toMatchObject({ status: "stale", snapshot: confirmed, confirmedSequence: 42 })
  })

  it("moves to failed with no snapshot when its first load fails", async () => {
    const session = new ControlPlaneSession(repository({ snapshots: [new Error("repository unavailable")] }))

    await session.load()

    expect(session.state).toMatchObject({ status: "failed", snapshot: null })
  })

  it("preserves a confirmed snapshot when a subsequent retry fails", async () => {
    const confirmed = snapshot(42)
    const session = new ControlPlaneSession(repository({
      snapshots: [confirmed],
      pages: [new Error("event stream unavailable")],
    }))

    await session.load()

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
