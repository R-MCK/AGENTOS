import {
  parseControlPlaneEventPage,
  parseControlPlaneSnapshot,
  type ControlPlaneEventPageV1,
  type ControlPlaneSnapshotV1,
} from "@/domain/control-plane-v1"
import type { ControlPlaneRepository } from "./control-centre-repository"

export type ControlPlaneSessionReason =
  | "event_progress_invalid"
  | "repository_unavailable"
  | "snapshot_behind_cursor"

type ConfirmedControlPlaneState = Readonly<{
  snapshot: ControlPlaneSnapshotV1
  confirmedSequence: number
}>

export type ControlPlaneSessionState =
  | Readonly<{
      status: "loading"
      snapshot: null
      confirmedSequence: null
      reconnectRequired: false
      reason: null
    }>
  | Readonly<{
      status: "loaded"
      snapshot: ControlPlaneSnapshotV1
      confirmedSequence: number
      reconnectRequired: false
      reason: null
    }>
  | Readonly<{
      status: "reconciling"
      snapshot: ControlPlaneSnapshotV1
      confirmedSequence: number
      reconnectRequired: boolean
      reason: ControlPlaneSessionReason | null
    }>
  | Readonly<{
      status: "stale"
      snapshot: ControlPlaneSnapshotV1
      confirmedSequence: number
      reconnectRequired: boolean
      reason: ControlPlaneSessionReason
    }>
  | Readonly<{
      status: "failed"
      snapshot: null
      confirmedSequence: null
      reconnectRequired: false
      reason: "repository_unavailable"
    }>

export type EventPageApplication =
  | Readonly<{
      status: "loaded"
      confirmedSequence: number
      reconnectRequired: false
      invalidationSequence: null
    }>
  | Readonly<{
      status: "reconciling"
      confirmedSequence: number
      reconnectRequired: boolean
      invalidationSequence: number | null
    }>

/**
 * Checks a page against the last confirmed cursor. Old progress is harmless:
 * it is discarded before checking the remaining events for contiguity.
 * Invalidations do not mutate a snapshot; they require a fresh one at or
 * beyond the page.
 */
export function applyEventPage(
  confirmed: ConfirmedControlPlaneState,
  page: ControlPlaneEventPageV1,
): EventPageApplication {
  if (
    page.after > confirmed.confirmedSequence
    || page.gapDetected
    || page.reconnectRequired
  ) {
    return Object.freeze({
      status: "reconciling" as const,
      confirmedSequence: confirmed.confirmedSequence,
      reconnectRequired: true as const,
      invalidationSequence: null,
    })
  }

  const progress = page.events.filter(event => event.sequence > confirmed.confirmedSequence)

  if (progress.some((event, index) => event.sequence !== confirmed.confirmedSequence + index + 1)) {
    return Object.freeze({
      status: "reconciling" as const,
      confirmedSequence: confirmed.confirmedSequence,
      reconnectRequired: true as const,
      invalidationSequence: null,
    })
  }

  if (progress.length === 0) {
    return Object.freeze({
      status: "loaded" as const,
      confirmedSequence: confirmed.confirmedSequence,
      reconnectRequired: false as const,
      invalidationSequence: null,
    })
  }

  return Object.freeze({
    status: "reconciling" as const,
    confirmedSequence: confirmed.confirmedSequence,
    reconnectRequired: false as const,
    invalidationSequence: progress.at(-1)!.sequence,
  })
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError"
}

function freezeState(state: ControlPlaneSessionState): ControlPlaneSessionState {
  return Object.freeze(state)
}

function freezeSnapshot(snapshot: ControlPlaneSnapshotV1): ControlPlaneSnapshotV1 {
  const seen = new WeakSet<object>()
  const freeze = (value: unknown): void => {
    if (value === null || typeof value !== "object" || seen.has(value)) return
    seen.add(value)
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  freeze(snapshot)
  return snapshot
}

/**
 * Owns the confirmed snapshot and cursor. Consumers receive state plus
 * load/retry/dispose only; they never observe raw payloads or transport errors.
 */
export class ControlPlaneSession {
  private activeRequest: AbortController | null = null
  private confirmed: ConfirmedControlPlaneState | null = null
  private minimumSnapshotSequence = 0
  private disposed = false
  private readonly listeners = new Set<() => void>()
  private readonly repository: ControlPlaneRepository
  private currentState: ControlPlaneSessionState = freezeState({
    status: "loading",
    snapshot: null,
    confirmedSequence: null,
    reconnectRequired: false,
    reason: null,
  })

  constructor(repository: ControlPlaneRepository) {
    this.repository = repository
  }

  get state(): ControlPlaneSessionState {
    return this.currentState
  }

  /** Observes immutable presentation-safe state only; callers never receive transport details. */
  subscribe(listener: () => void): () => void {
    if (this.disposed) return () => undefined
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async load(): Promise<void> {
    await this.refresh()
  }

  async retry(): Promise<void> {
    await this.refresh()
  }

  dispose(): void {
    this.disposed = true
    this.activeRequest?.abort()
    this.activeRequest = null
    this.listeners.clear()
  }

  private setState(state: ControlPlaneSessionState): void {
    if (this.disposed) return
    this.currentState = freezeState(state)
    for (const listener of this.listeners) {
      try { listener() } catch { /* Consumer failures must not alter session recovery. */ }
    }
  }

  private async refresh(): Promise<void> {
    if (this.disposed) return

    this.activeRequest?.abort()
    const request = new AbortController()
    this.activeRequest = request
    const prior = this.confirmed
    this.setState(prior === null
      ? {
          status: "loading",
          snapshot: null,
          confirmedSequence: null,
          reconnectRequired: false,
          reason: null,
        }
      : {
          status: "reconciling",
          snapshot: prior.snapshot,
          confirmedSequence: prior.confirmedSequence,
          reconnectRequired: false,
          reason: null,
        })

    await this.loadAndReconcile(request)
  }

  private requestIsCurrent(request: AbortController): boolean {
    return !this.disposed && this.activeRequest === request && !request.signal.aborted
  }

  private async loadAndReconcile(request: AbortController): Promise<void> {
    try {
      const candidate = parseControlPlaneSnapshot(await this.repository.loadSnapshot(request.signal))
      if (!this.requestIsCurrent(request)) return
      if (candidate.cursor.sequence < this.minimumSnapshotSequence) {
        this.stale("snapshot_behind_cursor")
        return
      }

      const page = parseControlPlaneEventPage(await this.repository.events(candidate.cursor.sequence, request.signal))
      if (!this.requestIsCurrent(request)) return
      const confirmed = this.confirmed
      const candidateBaseline = Object.freeze({
        snapshot: candidate,
        confirmedSequence: candidate.cursor.sequence,
      })
      // A newer candidate is only eligible to become confirmed when the page
      // was requested after that candidate. Older pages remain anchored to the
      // last confirmed snapshot and can trigger the normal invalidation reload.
      const baseline = confirmed === null || (
        candidate.cursor.sequence > confirmed.confirmedSequence
        && page.after >= candidate.cursor.sequence
      )
        ? candidateBaseline
        : confirmed!
      const application = applyEventPage(baseline, page)
      if (application.status === "loaded") {
        if (baseline === candidateBaseline) {
          this.confirm(candidate)
        }
        this.loaded()
        return
      }
      if (application.reconnectRequired || application.invalidationSequence === null) {
        this.rejectEventProgress()
        return
      }

      this.minimumSnapshotSequence = application.invalidationSequence
      if (this.confirmed !== null) {
        this.setState({
          status: "reconciling",
          snapshot: this.confirmed.snapshot,
          confirmedSequence: this.confirmed.confirmedSequence,
          reconnectRequired: false,
          reason: null,
        })
      }
      await this.reloadAfterInvalidation(request)
    } catch (error) {
      if (isAbort(error) || !this.requestIsCurrent(request)) return
      this.staleOrFailed()
    }
  }

  private async reloadAfterInvalidation(request: AbortController): Promise<void> {
    try {
      const refreshed = parseControlPlaneSnapshot(await this.repository.loadSnapshot(request.signal))
      if (!this.requestIsCurrent(request)) return
      if (refreshed.cursor.sequence < this.minimumSnapshotSequence) {
        this.stale("snapshot_behind_cursor")
        return
      }
      this.confirm(refreshed)
      this.loaded()
    } catch (error) {
      if (isAbort(error) || !this.requestIsCurrent(request)) return
      this.staleOrFailed()
    }
  }

  private confirm(snapshot: ControlPlaneSnapshotV1): void {
    const immutableSnapshot = freezeSnapshot(snapshot)
    this.confirmed = Object.freeze({ snapshot: immutableSnapshot, confirmedSequence: immutableSnapshot.cursor.sequence })
    this.minimumSnapshotSequence = immutableSnapshot.cursor.sequence
  }

  private loaded(): void {
    const confirmed = this.confirmed!
    this.setState({
      status: "loaded",
      snapshot: confirmed.snapshot,
      confirmedSequence: confirmed.confirmedSequence,
      reconnectRequired: false,
      reason: null,
    })
  }

  private rejectEventProgress(): void {
    const confirmed = this.confirmed
    if (confirmed === null) {
      this.staleOrFailed()
      return
    }
    this.setState({
      status: "reconciling",
      snapshot: confirmed.snapshot,
      confirmedSequence: confirmed.confirmedSequence,
      reconnectRequired: true,
      reason: "event_progress_invalid",
    })
  }

  private stale(reason: Extract<ControlPlaneSessionReason, "snapshot_behind_cursor">): void {
    const confirmed = this.confirmed
    if (confirmed === null) {
      this.staleOrFailed()
      return
    }
    this.setState({
      status: "stale",
      snapshot: confirmed.snapshot,
      confirmedSequence: confirmed.confirmedSequence,
      reconnectRequired: true,
      reason,
    })
  }

  private staleOrFailed(): void {
    const confirmed = this.confirmed
    if (confirmed === null) {
      this.setState({
        status: "failed",
        snapshot: null,
        confirmedSequence: null,
        reconnectRequired: false,
        reason: "repository_unavailable",
      })
      return
    }
    this.setState({
      status: "stale",
      snapshot: confirmed.snapshot,
      confirmedSequence: confirmed.confirmedSequence,
      reconnectRequired: true,
      reason: "repository_unavailable",
    })
  }
}
