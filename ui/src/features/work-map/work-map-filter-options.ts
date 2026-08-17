import type { WorkMapSnapshot } from "./domain/graph"
import { createWorkMapGraph, type GraphNode, type WorkMapNodeKind, type WorkMapNodeStatus } from "./domain/graph"
import { DEFAULT_RENDER_BUDGET, projectWorkMap, type WorkMapFilter } from "./domain/projection"

export type WorkMapFilterOption = Readonly<{ value: string; label: string }>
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

/** Never make an implementation identifier the visible label for a filter option. */
export function workMapNodeFilterLabel(node: GraphNode): string {
  const title = node.title.trim()
  const identifier = node.label.trim()
  if (!title || title === node.id) return identifier && identifier !== node.id ? identifier : "Unnamed work"
  return identifier && identifier !== title && identifier !== node.id ? `${title} (${identifier})` : title
}

function selectedOption(nodes: readonly GraphNode[], id: string | null): WorkMapFilterOption | null {
  const node = id ? nodes.find(candidate => candidate.id === id) : undefined
  return node ? { value: node.id, label: workMapNodeFilterLabel(node) } : null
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
    const candidateProjection = projectWorkMap(snapshot, candidateFilter, { requestedGroupID: null }, now, {
      maxNodes: Math.max(DEFAULT_RENDER_BUDGET.maxNodes, snapshot.nodes.length + 1),
      maxEdges: Math.max(DEFAULT_RENDER_BUDGET.maxEdges, snapshot.edges.length + 1),
    })
    return candidateProjection.nodeIDs.has(node.id) ? [{ value: node.id, label: workMapNodeFilterLabel(node) }] : []
  })
  if (selected && !options.some(option => option.value === selected.value)) options.push(selected)
  return options.sort(compareOptions)
}

export function availableWorkMapProjectOptions(snapshot: WorkMapSnapshot): readonly WorkMapFilterOption[] {
  return createWorkMapGraph(snapshot).nodes
    .filter(node => node.kind === "project")
    .map(node => ({ value: node.projectID, label: workMapNodeFilterLabel(node) }))
    .sort(compareOptions)
}
