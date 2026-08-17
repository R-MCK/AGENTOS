import { useCallback, useLayoutEffect, useRef, useState } from "react"
import type React from "react"

import { classifyDrag, normaliseViewport, scenePointFromClient, type WorkMapPoint } from "../domain/geometry"
import { releaseVelocity, resolveDrag, springPosition } from "../domain/physics"
import { keyboardDestination } from "../domain/navigation"
import type { WorkMapController } from "../use-work-map-controller"
import { WorkMapCanvas } from "./WorkMapCanvas"
import { WorkMapNodeButton } from "./WorkMapNodeButton"

const NODE_SIZE = { width: 184, height: 146 }
const FRAME_PADDING = 8

function fittedProjectViewport(positions: Readonly<Record<string, WorkMapPoint>>, viewport: { width: number; height: number }): typeof DEFAULT_FRAME {
  const points = Object.values(positions).filter(point => Number.isFinite(point.x) && Number.isFinite(point.y))
  if (!points.length || viewport.width <= 1 || viewport.height <= 1) return DEFAULT_FRAME
  const minX = Math.min(...points.map(point => point.x)) - NODE_SIZE.width / 2
  const maxX = Math.max(...points.map(point => point.x)) + NODE_SIZE.width / 2
  const minY = Math.min(...points.map(point => point.y)) - NODE_SIZE.height / 2
  const maxY = Math.max(...points.map(point => point.y)) + NODE_SIZE.height / 2
  const scale = Math.min(2.5, Math.max(0.35, Math.min((viewport.width - FRAME_PADDING * 2) / (maxX - minX), (viewport.height - FRAME_PADDING * 2) / (maxY - minY))))
  return { offset: { x: -(minX + maxX) * scale / 2, y: -(minY + maxY) * scale / 2 }, scale }
}

const DEFAULT_FRAME = { offset: { x: 0, y: 0 }, scale: 0.35 }

/** The sole rendered coordinate space: canvas paths and semantic node buttons share this stage. */
export function WorkMapGraphStage({ controller }: { controller: WorkMapController }) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const [viewportSize, setViewportSize] = useState({ width: 1, height: 1 })
  const gesture = useRef<null | {
    pointerID: number
    kind: "pan" | "drag"
    nodeID: string | null
    startClient: WorkMapPoint
    startScene: WorkMapPoint
    startViewport: typeof controller.viewport
    startPositions: typeof controller.layout.positions
    lastClient: WorkMapPoint
    dragged: boolean
  }>(null)
  const suppressClickForNode = useRef<string | null>(null)
  const clearSuppressionTimer = useRef<number | null>(null)
  const viewport = normaliseViewport(controller.viewport)
  const projection = controller.renderedProjection

  useLayoutEffect(() => {
    const element = viewportRef.current
    if (!element) return
    const measure = () => {
      const bounds = element.getBoundingClientRect()
      const next = { width: Math.max(1, Math.round(bounds.width)), height: Math.max(1, Math.round(bounds.height)) }
      setViewportSize(current => current.width === next.width && current.height === next.height ? current : next)
    }
    measure()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
    observer?.observe(element)
    window.addEventListener("resize", measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [])

  useLayoutEffect(() => {
    if (controller.scene.kind !== "project" || !controller.isViewportAutoFramed || !controller.frameViewport) return
    controller.frameViewport(fittedProjectViewport(controller.layout.positions, viewportSize))
  }, [controller, viewportSize])

  // The layout origin is the visual centre of the viewport. Browser events are
  // client coordinates; converting to this origin here is the only DOM-space
  // adjustment before geometry converts screen movement to scene coordinates.
  const pointAt = useCallback((clientX: number, clientY: number): WorkMapPoint => {
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect) return { x: clientX, y: clientY }
    return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 }
  }, [])
  const focusNode = useCallback((nodeID: string) => {
    requestAnimationFrame(() => {
      const node = [...document.querySelectorAll<HTMLButtonElement>("[data-work-map-node-id]")].find(candidate => candidate.dataset.workMapNodeId === nodeID)
      node?.focus()
    })
  }, [])
  const clearClickSuppression = useCallback(() => {
    if (clearSuppressionTimer.current !== null) window.clearTimeout(clearSuppressionTimer.current)
    clearSuppressionTimer.current = null
    suppressClickForNode.current = null
  }, [])
  const suppressNextClick = useCallback((nodeID: string | null) => {
    clearClickSuppression()
    if (!nodeID) return
    suppressClickForNode.current = nodeID
    clearSuppressionTimer.current = window.setTimeout(clearClickSuppression, 0)
  }, [clearClickSuppression])
  const finishGesture = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const active = gesture.current
    if (!active || active.pointerID !== event.pointerId) return false
    gesture.current = null
    if (active.kind === "drag" && active.dragged) suppressNextClick(active.nodeID)
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (active.kind === "drag" && active.nodeID && active.dragged) {
      const scale = active.startViewport.scale
      const translation = { x: (active.lastClient.x - active.startClient.x) / scale, y: (active.lastClient.y - active.startClient.y) / scale }
      const releaseClient = pointAt(event.clientX, event.clientY)
      const velocity = releaseVelocity(translation, { x: (releaseClient.x - active.startClient.x) / scale, y: (releaseClient.y - active.startClient.y) / scale })
      if (!controller.preferences.reducedMotion) {
        const current = controller.layout.positions[active.nodeID]
        const target = current ? { x: current.x + velocity.x, y: current.y + velocity.y } : null
        if (current && target) controller.checkpointLayout({ ...controller.layout.positions, [active.nodeID]: springPosition(current, target, velocity, 0.35) })
      }
    }
    return active.dragged
  }, [controller, pointAt, suppressNextClick])
  const cancelGesture = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const active = gesture.current
    if (!active || active.pointerID !== event.pointerId) return
    gesture.current = null
    clearClickSuppression()
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }, [clearClickSuppression])
  const lostPointerCapture = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const active = gesture.current
    if (!active || active.pointerID !== event.pointerId) return
    gesture.current = null
    clearClickSuppression()
  }, [clearClickSuppression])
  const onNodePointerDown = useCallback((nodeID: string, event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.isPrimary === false || event.button !== 0 || gesture.current) return
    const client = pointAt(event.clientX, event.clientY)
    controller.recordViewportPointerAnchor(client)
    const startScene = scenePointFromClient(client, controller.viewport)
    gesture.current = { pointerID: event.pointerId, kind: "drag", nodeID, startClient: client, startScene, startViewport: controller.viewport, startPositions: controller.layout.positions, lastClient: client, dragged: false }
    event.currentTarget.setPointerCapture?.(event.pointerId)
    if (event.pointerType === "touch") event.preventDefault()
  }, [controller, pointAt])
  const onPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.isPrimary === false || event.button !== 0 || gesture.current || (event.target as Element).closest("[data-work-map-node-id]")) return
    const client = pointAt(event.clientX, event.clientY)
    controller.recordViewportPointerAnchor(client)
    gesture.current = { pointerID: event.pointerId, kind: "pan", nodeID: null, startClient: client, startScene: scenePointFromClient(client, controller.viewport), startViewport: controller.viewport, startPositions: controller.layout.positions, lastClient: client, dragged: false }
    event.currentTarget.setPointerCapture?.(event.pointerId)
    if (event.pointerType === "touch") event.preventDefault()
  }, [controller, pointAt])
  const onPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement | HTMLButtonElement>) => {
    if (event.isPrimary !== false) controller.recordViewportPointerAnchor(pointAt(event.clientX, event.clientY))
    const active = gesture.current
    if (!active || active.pointerID !== event.pointerId) return
    const client = pointAt(event.clientX, event.clientY)
    const screenTranslation = { x: client.x - active.startClient.x, y: client.y - active.startClient.y }
    if (!active.dragged && classifyDrag(screenTranslation) === "click") return
    active.dragged = true
    active.lastClient = client
    event.preventDefault()
    if (active.kind === "pan") {
      controller.setViewport({ offset: { x: active.startViewport.offset.x + screenTranslation.x, y: active.startViewport.offset.y + screenTranslation.y }, scale: active.startViewport.scale })
      return
    }
    if (!active.nodeID) return
    const currentScene = scenePointFromClient(client, active.startViewport)
    const startPosition = active.startPositions[active.nodeID]
    if (!startPosition) return
    const target = { x: startPosition.x + currentScene.x - active.startScene.x, y: startPosition.y + currentScene.y - active.startScene.y }
    const resolved = resolveDrag({ draggedID: active.nodeID, target, layout: { positions: active.startPositions, pinnedNodeIDs: controller.layout.pinnedNodeIDs }, edges: projection.edges, visibleNodeIDs: projection.nodeIDs, taskAnchorIDs: new Set(projection.nodes.filter(node => node.kind === "task_run").map(node => node.id)) })
    controller.checkpointLayout(resolved.positions)
  }, [controller, pointAt, projection.edges, projection.nodeIDs, projection.nodes])
  const onPointerUp = useCallback((event: React.PointerEvent<HTMLDivElement | HTMLButtonElement>) => {
    const didDrag = finishGesture(event)
    if (didDrag) event.preventDefault()
  }, [finishGesture])
  const onWheel = useCallback((event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault()
    const anchor = pointAt(event.clientX, event.clientY)
    controller.recordViewportPointerAnchor(anchor)
    controller.zoomViewport(Math.exp(-event.deltaY * 0.001), anchor)
  }, [controller, pointAt])
  const onNodeClick = useCallback((nodeID: string, event: React.MouseEvent<HTMLButtonElement>) => {
    // Browsers dispatch click after pointerup; a completed drag must not select.
    if (suppressClickForNode.current === nodeID) {
      clearClickSuppression()
      event.preventDefault()
      event.stopPropagation()
      return
    }
    controller.select(nodeID)
  }, [clearClickSuppression, controller])
  const onNodeKeyDown = useCallback((nodeID: string, event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === " ") { event.preventDefault(); controller.select(nodeID); controller.focus(nodeID); return }
    if (event.key === "Enter") { event.preventDefault(); controller.select(nodeID); return }
    const direction = event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : event.key === "ArrowLeft" ? "left" : event.key === "ArrowRight" ? "right" : null
    if (!direction) return
    event.preventDefault()
    const destination = controller.keyboardFocusedNodeID ? keyboardDestination(controller.keyboardFocusedNodeID, direction, controller.layout.positions, projection.edges) : null
    controller.stopFollowing()
    if (controller.moveSelection(direction) && destination) {
      focusNode(destination)
    }
  }, [controller, focusNode, projection.edges])
  const onKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape") return
    const activeNodeID = (event.target as Element).closest<HTMLButtonElement>("[data-work-map-node-id]")?.dataset.workMapNodeId ?? controller.keyboardFocusedNodeID
    const projectNodeID = controller.scene.kind === "project" ? controller.scene.projectNodeID : null
    controller.handleEscape()
    requestAnimationFrame(() => {
      if (activeNodeID) {
        const node = [...document.querySelectorAll<HTMLButtonElement>("[data-work-map-node-id]")].find(candidate => candidate.dataset.workMapNodeId === activeNodeID)
        if (node) { node.focus(); return }
      }
      if (projectNodeID) {
        const project = [...document.querySelectorAll<HTMLButtonElement>("[data-work-map-node-id]")].find(candidate => candidate.dataset.workMapNodeId === projectNodeID)
        if (project) { project.focus(); return }
      }
      document.querySelector<HTMLButtonElement>("[aria-label='Work map breadcrumb'] button")?.focus()
    })
  }, [controller])
  return (
    <div ref={viewportRef} className="work-map-viewport" onKeyDown={onKeyDown} onLostPointerCapture={lostPointerCapture} onPointerCancel={cancelGesture} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onWheel={onWheel}>
      <div className="work-map-stage" data-testid="work-map-stage" style={{ transform: `translate(${viewport.offset.x}px, ${viewport.offset.y}px) scale(${viewport.scale})` }}>
        <div className="work-map-origin">
          <WorkMapCanvas edges={projection.edges} positions={controller.layout.positions} scale={viewport.scale} viewport={viewportSize} />
          {projection.nodes.map(node => {
            const position = controller.layout.positions[node.id]
            const projectName = projection.nodes.find(candidate => candidate.kind === "project" && candidate.projectID === node.projectID)?.title ?? node.projectID
            return position ? <WorkMapNodeButton key={node.id} keyboardFocused={controller.keyboardFocusedNodeID === node.id} node={node} onContextFocus={controller.focus} onFocus={controller.establishKeyboardFocus} onInspect={controller.select} onKeyDown={onNodeKeyDown} onLostPointerCapture={lostPointerCapture} onNodeClick={onNodeClick} onPin={controller.pin} onPointerCancel={cancelGesture} onPointerDown={onNodePointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onUnpin={controller.unpin} pinned={controller.layout.pinnedNodeIDs.has(node.id)} position={position} projectName={projectName} selected={controller.selectedNodeID === node.id} /> : null
          })}
        </div>
      </div>
    </div>
  )
}
