import type { WorkMapSnapshot } from "./domain/graph"
import { createWorkMapGraph, type GraphNode, type WorkMapNodeKind, type WorkMapNodeStatus } from "./domain/graph"
import { DEFAULT_RENDER_BUDGET, projectWorkMap, type WorkMapFilter } from "./domain/projection"

export type WorkMapFilterOption<Value extends string = string> = Readonly<{ value: Value; label: string; available: boolean }>
export type WorkMapEntityFilterKey = "taskID" | "agentID" | "runnerID" | "gateID"

export const workMapStatusOptions: readonly Readonly<{ value: WorkMapNodeStatus; label: string }>[] = [
  { value: "running", label: "Running" },
  { value: "waiting", label: "Waiting" },
  { value: "blocked", label: "Needs attention" },
  { value: "failed", label: "Failed" },
  { value: "restricted", label: "Restricted" },
  { value: "unknown", label: "Unknown" },
  { value: "passed", label: "Passed" },
  { value: "completed", label: "Completed" },
]

export const workMapKindOptions: readonly Readonly<{ value: WorkMapNodeKind; label: string }>[] = [
  { value: "project", label: "Projects" },
  { value: "shadow_ticket", label: "Shadow tickets" },
  { value: "task_run", label: "Task runs" },
  { value: "agent_attempt", label: "Agent attempts" },
  { value: "gate", label: "Gates" },
  { value: "artifact", label: "Artifacts" },
  { value: "runner", label: "Runners" },
  { value: "human_input", label: "Human input" },
]

export const workMapEntityFilters: readonly Readonly<{ key: WorkMapEntityFilterKey; kind: WorkMapNodeKind; label: string }>[] = [
  { key: "taskID", kind: "task_run", label: "Task" },
  { key: "agentID", kind: "agent_attempt", label: "Agent" },
  { key: "runnerID", kind: "runner", label: "Runner" },
  { key: "gateID", kind: "gate", label: "Gate" },
]

function compareOptions(left: WorkMapFilterOption, right: WorkMapFilterOption): number {
  return left.label.localeCompare(right.label) || left.value.localeCompare(right.value)
}

function boundedCandidateHasResults(snapshot: WorkMapSnapshot, filter: WorkMapFilter, now: Date): boolean {
  return projectWorkMap(snapshot, filter, { requestedGroupID: null }, now, DEFAULT_RENDER_BUDGET).nodes.length > 0
}

function selectableMultiValueOptions<Value extends WorkMapNodeStatus | WorkMapNodeKind>(
  options: readonly Readonly<{ value: Value; label: string }>[],
  selected: ReadonlySet<Value>,
  replace: (value: Value) => WorkMapFilter,
  snapshot: WorkMapSnapshot,
  now: Date,
): readonly WorkMapFilterOption<Value>[] {
  return options.flatMap(option => {
    const available = boundedCandidateHasResults(snapshot, replace(option.value), now)
    if (!available && !selected.has(option.value)) return []
    return [{ value: option.value, label: available ? option.label : `${option.label} (no matching work)`, available }]
  })
}

/** Each status replaces (rather than intersects) the current status OR-set. */
export function availableWorkMapStatusOptions(snapshot: WorkMapSnapshot, filter: WorkMapFilter, now: Date): readonly WorkMapFilterOption<WorkMapNodeStatus>[] {
  return selectableMultiValueOptions(workMapStatusOptions, filter.statuses, status => ({ ...filter, statuses: new Set([status]) }), snapshot, now)
}

/** Each type replaces (rather than intersects) the current type OR-set. */
export function availableWorkMapKindOptions(snapshot: WorkMapSnapshot, filter: WorkMapFilter, now: Date): readonly WorkMapFilterOption<WorkMapNodeKind>[] {
  return selectableMultiValueOptions(workMapKindOptions, filter.kinds, kind => ({ ...filter, kinds: new Set([kind]) }), snapshot, now)
}

const opaqueIdentifier = /^[a-f0-9]{64}$/
const fallbackLabelByKind: Readonly<Record<WorkMapNodeKind, string>> = {
  project: "Project", shadow_ticket: "Shadow ticket", task_run: "Task run", agent_attempt: "Agent attempt",
  gate: "Gate", artifact: "Artifact", runner: "Runner", human_input: "Human input",
  history_group: "Earlier history", overflow_group: "Additional matching work",
}

function humanText(value: string): string | null {
  const trimmed = value.trim()
  return trimmed && !opaqueIdentifier.test(trimmed) ? trimmed : null
}

/** Never make an implementation identifier the visible label for a filter option. */
export function workMapNodeFilterLabel(node: GraphNode): string {
  const title = humanText(node.title)
  const identifier = humanText(node.label)
  if (title && identifier && identifier !== title) return `${title} (${identifier})`
  return title ?? identifier ?? fallbackLabelByKind[node.kind]
}

function selectedOption(nodes: readonly GraphNode[], id: string | null): WorkMapFilterOption | null {
  const node = id ? nodes.find(candidate => candidate.id === id) : undefined
  return node ? { value: node.id, label: workMapNodeFilterLabel(node), available: false } : null
}

/**
 * Entity choices remain valid only when their scope intersects the current
 * filters. The selected choice is retained so an intentionally empty
 * intersection can be seen and cleared rather than silently rewritten.
 */
export function availableWorkMapEntityOptions(snapshot: WorkMapSnapshot, filter: WorkMapFilter, key: WorkMapEntityFilterKey, now: Date): readonly WorkMapFilterOption[] {
  const graph = createWorkMapGraph(snapshot)
  const config = workMapEntityFilters.find(candidate => candidate.key === key)!
  const selected = selectedOption(graph.nodes, filter[key])
  const options = graph.nodes.flatMap(node => {
    if (node.kind !== config.kind) return []
    const candidateFilter = { ...filter, [key]: node.id }
    const candidateProjection = projectWorkMap(snapshot, candidateFilter, { requestedGroupID: null }, now, DEFAULT_RENDER_BUDGET)
    return candidateProjection.nodeIDs.has(node.id) ? [{ value: node.id, label: workMapNodeFilterLabel(node), available: true }] : []
  })
  if (selected && !options.some(option => option.value === selected.value)) options.push(selected)
  return options.sort(compareOptions)
}

/**
 * There are normally few projects; each candidate uses the same 250/500 bounded
 * projection as the renderer, keeping this intersection check predictable.
 */
export function availableWorkMapProjectOptions(snapshot: WorkMapSnapshot, filter: WorkMapFilter, now: Date): readonly WorkMapFilterOption[] {
  const graph = createWorkMapGraph(snapshot)
  const selected = filter.projectID
  return graph.nodes.flatMap(node => {
    if (node.kind !== "project") return []
    const candidateFilter = { ...filter, projectID: node.projectID }
    const candidateProjection = projectWorkMap(snapshot, candidateFilter, { requestedGroupID: null }, now, DEFAULT_RENDER_BUDGET)
    const available = candidateProjection.nodeIDs.has(node.id)
    return available || node.projectID === selected ? [{ value: node.projectID, label: available ? workMapNodeFilterLabel(node) : `${workMapNodeFilterLabel(node)} (no matching work)`, available }] : []
  }).sort(compareOptions)
}
