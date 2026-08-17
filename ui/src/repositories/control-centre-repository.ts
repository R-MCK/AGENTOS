import type {
  ControlPlaneEventPageV1,
  ControlPlaneSnapshotV1,
} from "@/domain/control-plane-v1"
import type { ControlCentreSnapshot, DraftTaskInput, TaskRecord } from "@/domain/control-plane"

export interface ControlPlaneRepository {
  loadSnapshot(signal: AbortSignal): Promise<ControlPlaneSnapshotV1>
  events(after: number, signal: AbortSignal): Promise<ControlPlaneEventPageV1>
}

/**
 * @deprecated Compatibility-only preview seam. Task 13 removes this after the
 * React surfaces consume ControlPlaneSession.
 */
export interface ControlCentreRepository {
  loadSnapshot(): Promise<ControlCentreSnapshot>
  createLocalDraft(input: DraftTaskInput): Promise<TaskRecord>
}
