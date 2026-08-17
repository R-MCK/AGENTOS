import { Eye, Maximize2, Pin, PinOff } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { GraphEdge, GraphNode } from "../domain/graph"
import type { WorkMapController } from "../use-work-map-controller"
import { workMapRelationshipLabel } from "./work-map-relationship"

const displayKind = (kind: GraphNode["kind"]) => kind.replaceAll("_", " ")
const displayStatus = (status: GraphNode["status"]) => status === "unknown" ? "UNKNOWN" : status.replaceAll("_", " ")

function relatedNodes(selected: GraphNode, edges: readonly GraphEdge[], nodes: readonly GraphNode[], direction: "incoming" | "outgoing") {
  return edges.flatMap(edge => {
    const neighborID = direction === "incoming" ? edge.targetID === selected.id ? edge.sourceID : null : edge.sourceID === selected.id ? edge.targetID : null
    const neighbor = neighborID ? nodes.find(node => node.id === neighborID) : undefined
    return neighbor ? [{ edge, neighbor }] : []
  })
}

export function WorkMapInspector({ controller }: { controller: WorkMapController }) {
  const selected = controller.selectedNodeID ? controller.renderedProjection.nodes.find(node => node.id === controller.selectedNodeID) ?? null : null
  if (!selected) return <Card className="work-map-inspector"><CardHeader><CardTitle>Inspector</CardTitle><CardDescription>{controller.selectedNode ? "Selected node is not visible in this scene." : "Select a visible work-map node to review its closed typed fields."}</CardDescription></CardHeader></Card>
  const nodes = controller.renderedProjection.nodes
  const incoming = relatedNodes(selected, controller.renderedProjection.edges, nodes, "incoming")
  const outgoing = relatedNodes(selected, controller.renderedProjection.edges, nodes, "outgoing")
  const projectName = nodes.find(node => node.kind === "project" && node.projectID === selected.projectID)?.title ?? selected.projectID
  const restricted = selected.status === "restricted"
  return (
    <Card className="work-map-inspector">
      <CardHeader><CardTitle>Inspector</CardTitle><CardDescription>Read-only, closed typed work-map fields.</CardDescription></CardHeader>
      <CardContent>
        <dl className="work-map-inspector-fields"><div><dt>Type</dt><dd>{displayKind(selected.kind)}</dd></div><div><dt>Status</dt><dd>{displayStatus(selected.status)}</dd></div><div><dt>Project</dt><dd>{projectName}</dd></div><div><dt>Identifier</dt><dd>{selected.label}</dd></div></dl>
        {restricted ? <p className="work-map-safe-summary"><Eye aria-hidden="true" />Restricted node: only a bounded summary is available.</p> : null}
        <section aria-label="Incoming relationships" className="work-map-relationships"><h3>Incoming</h3>{incoming.length ? incoming.map(({ edge, neighbor }) => <p key={edge.id}>Incoming: {workMapRelationshipLabel[edge.relationship]} — {neighbor.title}</p>) : <p>No incoming relationships in this view.</p>}</section>
        <section aria-label="Outgoing relationships" className="work-map-relationships"><h3>Outgoing</h3>{outgoing.length ? outgoing.map(({ edge, neighbor }) => <p key={edge.id}>Outgoing: {workMapRelationshipLabel[edge.relationship]} — {neighbor.title}</p>) : <p>No outgoing relationships in this view.</p>}</section>
        {controller.layout.pinnedNodeIDs.has(selected.id) ? <Button onClick={() => controller.unpin(selected.id)} size="sm" type="button" variant="outline"><PinOff data-icon="inline-start" />Unpin node</Button> : <Button onClick={() => controller.pin(selected.id)} size="sm" type="button" variant="outline"><Pin data-icon="inline-start" />Pin node</Button>}
        {controller.followedNodeID === selected.id ? <Button onClick={() => controller.stopFollowing()} size="sm" type="button" variant="outline">Stop following</Button> : <Button onClick={() => controller.followSelected()} size="sm" type="button" variant="outline">Follow selected node</Button>}
        {selected.kind === "project" && controller.scene.kind === "constellation" ? <Button onClick={() => controller.focusProject(selected.id)} size="sm" type="button"><Maximize2 data-icon="inline-start" />Open project graph</Button> : null}
        {controller.localFocusNodeID ? <Button onClick={() => controller.showFullProject()} size="sm" type="button" variant="outline">Show full project</Button> : null}
      </CardContent>
    </Card>
  )
}
