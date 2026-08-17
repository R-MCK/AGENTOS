import {
  parseControlPlaneEventPage,
  parseControlPlaneSnapshot,
  type ControlPlaneEventPageV1,
  type ControlPlaneSnapshotV1,
} from "@/domain/control-plane-v1"
import {
  createShadowControlPlaneFixture,
  createWorkMapBudgetFixture,
} from "@/data/control-plane-fixtures"
import type { ControlPlaneRepository } from "./control-centre-repository"

export type ControlPlaneFixtureMode = "factory_shadow" | "work_map_budget"

export interface ControlPlaneFixtureSource {
  snapshot(): unknown | Promise<unknown>
  events(after: number): unknown | Promise<unknown>
}

function abortError(): DOMException {
  return new DOMException("Control plane repository request was cancelled", "AbortError")
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortError()
}

function emptyEventPage(after: number): unknown {
  return {
    schema: "agentos.control-plane.events",
    version: 1,
    events: [],
    after,
    nextAfter: after,
    hasMore: false,
    gapDetected: false,
    reconnectRequired: false,
  }
}

function sourceFor(mode: ControlPlaneFixtureMode): ControlPlaneFixtureSource {
  switch (mode) {
    case "factory_shadow":
      return { snapshot: createShadowControlPlaneFixture, events: emptyEventPage }
    case "work_map_budget":
      return { snapshot: createWorkMapBudgetFixture, events: emptyEventPage }
  }
}

/**
 * The only repository available in the packaged preview. It deliberately
 * parses raw fixture values at the boundary just as a future transport adapter
 * must, and does not substitute a different source on error.
 */
export class FixtureControlPlaneRepository implements ControlPlaneRepository {
  private readonly source: ControlPlaneFixtureSource
  readonly mode: ControlPlaneFixtureMode

  constructor(
    mode: ControlPlaneFixtureMode,
    source: ControlPlaneFixtureSource = sourceFor(mode),
  ) {
    this.mode = mode
    this.source = source
  }

  async loadSnapshot(signal: AbortSignal): Promise<ControlPlaneSnapshotV1> {
    throwIfAborted(signal)
    const raw = await this.source.snapshot()
    throwIfAborted(signal)
    return parseControlPlaneSnapshot(raw)
  }

  async events(after: number, signal: AbortSignal): Promise<ControlPlaneEventPageV1> {
    throwIfAborted(signal)
    const raw = await this.source.events(after)
    throwIfAborted(signal)
    return parseControlPlaneEventPage(raw)
  }
}
