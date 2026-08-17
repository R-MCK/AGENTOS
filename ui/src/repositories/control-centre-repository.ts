import type {
  ControlPlaneEventPageV1,
  ControlPlaneSnapshotV1,
} from "@/domain/control-plane-v1"

export interface ControlPlaneRepository {
  loadSnapshot(signal: AbortSignal): Promise<ControlPlaneSnapshotV1>
  events(after: number, signal: AbortSignal): Promise<ControlPlaneEventPageV1>
}
