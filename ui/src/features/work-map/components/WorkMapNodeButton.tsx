import { AlertTriangle, Boxes, CircleHelp, CirclePause, CirclePlay, FileOutput, GitPullRequest, Group, Landmark, Server, ShieldCheck, Ticket, UserRound } from "lucide-react"
import type React from "react"

import { ContextMenu, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu"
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
  onNodeClick(nodeID: string, event: React.MouseEvent<HTMLButtonElement>): void
  onFocus(nodeID: string): void
  onKeyDown(nodeID: string, event: React.KeyboardEvent<HTMLButtonElement>): void
  onPointerDown(nodeID: string, event: React.PointerEvent<HTMLButtonElement>): void
  onPointerMove(event: React.PointerEvent<HTMLButtonElement>): void
  onPointerUp(event: React.PointerEvent<HTMLButtonElement>): void
  onPointerCancel(event: React.PointerEvent<HTMLButtonElement>): void
  onLostPointerCapture(event: React.PointerEvent<HTMLButtonElement>): void
  onInspect(nodeID: string): void
  onContextFocus(nodeID: string): boolean
  onPin(nodeID: string): void
  onUnpin(nodeID: string): void
  pinned: boolean
}>

export function WorkMapNodeButton({ node, position, projectName, selected, keyboardFocused, onNodeClick, onFocus, onKeyDown, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture, onInspect, onContextFocus, onPin, onUnpin, pinned }: WorkMapNodeButtonProps) {
  const Icon = iconByKind[node.kind]
  const stage = node.kind === "shadow_ticket" ? node.status === "restricted" ? "Shadow stage: held" : node.status === "blocked" ? "Shadow stage: needs attention" : "Shadow stage: would dispatch" : null
  return <ContextMenu>
    <ContextMenuTrigger className="work-map-node-trigger" style={{ left: `${position.x}px`, top: `${position.y}px` }}>
      <button
      aria-label={`${kindLabel(node.kind)}: ${node.title} — status: ${statusLabel(node.status)} — project: ${projectName}`}
      aria-pressed={selected}
      className="work-map-node"
      data-work-map-node-id={node.id}
      data-keyboard-focused={keyboardFocused || undefined}
      data-kind={node.kind}
      data-selected={selected || undefined}
      data-status={node.status}
      onClick={event => onNodeClick(node.id, event)}
      onDoubleClick={() => onContextFocus(node.id)}
      onFocus={() => onFocus(node.id)}
      onKeyDown={event => onKeyDown(node.id, event)}
      onPointerDown={event => onPointerDown(node.id, event)}
      onPointerMove={event => { onPointerMove(event); event.stopPropagation() }}
      onPointerUp={event => { onPointerUp(event); event.stopPropagation() }}
      onPointerCancel={event => { onPointerCancel(event); event.stopPropagation() }}
      onLostPointerCapture={event => { onLostPointerCapture(event); event.stopPropagation() }}
      style={{ left: `${position.x}px`, top: `${position.y}px` }}
      type="button"
    >
      <span className="work-map-node-icon" aria-hidden="true"><Icon /></span>
      <span className="work-map-node-copy"><strong>{node.label}</strong><span>{node.title}</span>{stage ? <span>{stage}</span> : null}</span>
      <NodeStatusMark status={node.status} />
      </button>
    </ContextMenuTrigger>
    <ContextMenuContent>
      <ContextMenuGroup>
        <ContextMenuLabel>{node.label}</ContextMenuLabel>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={() => onInspect(node.id)}>Inspect</ContextMenuItem>
        <ContextMenuItem onClick={() => onContextFocus(node.id)}>Focus</ContextMenuItem>
        <ContextMenuItem onClick={() => pinned ? onUnpin(node.id) : onPin(node.id)}>{pinned ? "Unpin" : "Pin"}</ContextMenuItem>
      </ContextMenuGroup>
    </ContextMenuContent>
  </ContextMenu>
}
