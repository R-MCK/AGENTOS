import type { ControlCentreSnapshot, DraftTaskInput, TaskRecord } from "@/domain/control-plane"

export interface ControlCentreRepository {
  loadSnapshot(): Promise<ControlCentreSnapshot>
  createLocalDraft(input: DraftTaskInput): Promise<TaskRecord>
}
