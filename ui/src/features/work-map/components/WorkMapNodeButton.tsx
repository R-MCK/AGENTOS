import { AlertTriangle, Boxes, CircleHelp, CirclePause, CirclePlay, FileOutput, GitPullRequest, Group, Landmark, Server, ShieldCheck, Ticket, UserRound } from "lucide-react"

import type { GraphNode } from "../domain/graph"
import type { WorkMapPoint } from "../domain/geometry"

const iconByKind = {
  project: Landmark,
  shadow_ticket: Ticket,
  task_run: GitPullRequest,
  agent_attempt: UserRound,
  gate: ShieldCheck,
  artifact: FileOutput,
  runner: Server,
  human_input: CirclePause,
  history_group: Group,
  overflow_group: Boxes,
} as const

const kindLabel = (kind: GraphNode["kind"]) => kind.replaceAll("_", " ")
const statusLabel = (status: GraphNode["status"]) => status === "unknown" ? "UNKNOWN" : status.replaceAll("_", " ")

function NodeStatusMark({ status }: { status: GraphNode["status"] }) {
  const Icon = status === "unknown" || status === "restricted" ? CircleHelp : status === "blocked" || status === "failed" ? AlertTriangle : status === "waiting" ? CirclePause : CirclePlay
  return <span className="work-map-node-status" data-status={status}><Icon aria-hidden="true" />{statusLabel(status)}</span>
}

type WorkMapNodeButtonProps = Readonly<{
  node: GraphNode
  position: WorkMapPoint
  projectName: string
  selected: boolean
  keyboardFocused: boolean
  onSelect(nodeID: string): void
  onFocus(nodeID: string): void
}>

export function WorkMapNodeButton({ node, position, projectName, selected, keyboardFocused, onSelect, onFocus }: WorkMapNodeButtonProps) {
  const Icon = iconByKind[node.kind]
  const stage = node.kind === "shadow_ticket" ? node.status === "restricted" ? "Shadow stage: held" : node.status === "blocked" ? "Shadow stage: needs attention" : "Shadow stage: would dispatch" : null
  return (
    <button
      aria-label={`${kindLabel(node.kind)}: ${node.title} — status: ${statusLabel(node.status)} — project: ${projectName}`}
      aria-pressed={selected}
      className="work-map-node"
      data-keyboard-focused={keyboardFocused || undefined}
      data-kind={node.kind}
      data-selected={selected || undefined}
      data-status={node.status}
      onClick={() => onSelect(node.id)}
      onFocus={() => onFocus(node.id)}
      style={{ left: `${position.x + 500}px`, top: `${position.y + 320}px` }}
      type="button"
    >
      <span className="work-map-node-icon" aria-hidden="true"><Icon /></span>
      <span className="work-map-node-copy"><strong>{node.label}</strong><span>{node.title}</span>{stage ? <span>{stage}</span> : null}</span>
      <NodeStatusMark status={node.status} />
    </button>
  )
}
