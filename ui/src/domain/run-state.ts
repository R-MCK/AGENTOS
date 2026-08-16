export const RUN_STATES = [
  "draft", "admitted", "queued", "running", "validating", "publishing_pr",
  "ready_for_human", "awaiting_input", "remediating", "failed", "cancelled", "closed",
] as const

export type RunState = (typeof RUN_STATES)[number]

const RUN_STATE_LABELS: Record<RunState, string> = {
  draft: "Draft", admitted: "Admitted", queued: "Queued", running: "Running", validating: "Validating",
  publishing_pr: "Publishing PR", ready_for_human: "Ready for human", awaiting_input: "Awaiting input",
  remediating: "Remediating", failed: "Failed", cancelled: "Cancelled", closed: "Closed",
}

export function runStateLabel(state: RunState): string {
  return RUN_STATE_LABELS[state]
}
