import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import type { ControlPlaneSessionState } from "@/repositories/control-plane-session"
import { ControlPlaneSession } from "@/repositories/control-plane-session"
import { canonicalWorkMapLayout, type WorkMapLayout, type WorkMapSceneMode } from "./domain/layout"
import { isFinitePoint, normaliseViewport, viewportAfterPan, viewportAfterZoom, DEFAULT_WORK_MAP_VIEWPORT, type WorkMapPoint, type WorkMapViewport } from "./domain/geometry"
import type { GraphNode, WorkMapNodeKind, WorkMapNodeStatus } from "./domain/graph"
import { DEFAULT_WORK_MAP_FILTER, DEFAULT_RENDER_BUDGET, projectWorkMap, type WorkMapFilter, type WorkMapProjection, type WorkMapProjectionExpansion, type WorkMapRenderBudget } from "./domain/projection"
import { loadWorkMapPreferences, saveWorkMapPreferences, type WorkMapPresentationPreferences, type WorkMapStorage } from "./domain/preferences"
import { keyboardDestination, type WorkMapNavigationDirection } from "./domain/navigation"

export type WorkMapStatusCode = "loading" | "loaded" | "reconciling" | "stale" | "failed" | "layout_paused"
export type WorkMapLayoutStatus = "ready" | "paused"
export type WorkMapBrowserPreferences = Readonly<{ reducedMotion: boolean; increasedContrast: boolean; reducedTransparency: boolean }>

export type WorkMapControllerOptions = Readonly<{
  session: ControlPlaneSession
  /** Allows a parent that already observes the session to provide its current immutable state. */
  sessionState?: ControlPlaneSessionState
  storage?: WorkMapStorage
  now?: () => Date
  budget?: WorkMapRenderBudget
  matchMedia?: (query: string) => MediaQueryList
}>

export type WorkMapController = Readonly<{
  scene: WorkMapSceneMode
  projection: WorkMapProjection
  renderedProjection: WorkMapProjection
  layout: WorkMapLayout
  layoutStatus: WorkMapLayoutStatus
  selectedNodeID: string | null
  selectedNode: GraphNode | null
  localFocusNodeID: string | null
  followedNodeID: string | null
  followedNode: GraphNode | null
  keyboardFocusedNodeID: string | null
  hasActiveFilters: boolean
  canResetLayout: boolean
  expansion: WorkMapProjectionExpansion
  filter: WorkMapFilter
  /** The exact clock used to calculate the current projection and filter options. */
  projectionNow: Date
  viewport: WorkMapViewport
  /** True only while the renderer may adapt the initial/recentred project frame to measured stage bounds. */
  isViewportAutoFramed?: boolean
  viewportPointerAnchor: WorkMapPoint
  preferences: WorkMapBrowserPreferences
  status: Readonly<{ code: WorkMapStatusCode; copy: string }>
  sessionState: ControlPlaneSessionState
  select(nodeID: string | null): void
  establishKeyboardFocus(nodeID: string | null): void
  moveSelection(direction: WorkMapNavigationDirection): boolean
  focus(nodeID?: string): boolean
  focusProject(projectNodeID: string): boolean
  showFullProject(): void
  handleEscape(): void
  setFilter(filter: WorkMapFilter): void
  updateFilter(update: Partial<Pick<WorkMapFilter, "timeRange" | "query" | "projectID" | "taskID" | "agentID" | "runnerID" | "gateID">> & Readonly<{ statuses?: ReadonlySet<WorkMapNodeStatus>; kinds?: ReadonlySet<WorkMapNodeKind> }>): void
  clearFilters(): void
  setViewport(viewport: WorkMapViewport): void
  panViewport(translation: WorkMapPoint): void
  zoomViewport(factor: number, anchor?: WorkMapPoint): void
  recordViewportPointerAnchor(anchor: WorkMapPoint): void
  recenterViewport(): void
  frameViewport?(viewport: WorkMapViewport): void
  pin(nodeID: string): void
  unpin(nodeID: string): void
  followSelected(): void
  stopFollowing(): void
  checkpointLayout(positions: Readonly<Record<string, WorkMapPoint>>): void
  applyConfirmedLayout(positions: Readonly<Record<string, WorkMapPoint>>): void
  resetLayout(): void
  syncSession(): void
  retry(): Promise<void>
}>

type MediaListener = (event: MediaQueryListEvent) => void
const emptyProjection: WorkMapProjection = { nodes: [], edges: [], nodeIDs: new Set(), expansionMembers: new Map(), expansionEdges: new Map() }
const defaultBrowserPreferences: WorkMapBrowserPreferences = { reducedMotion: false, increasedContrast: false, reducedTransparency: false }
const DEFAULT_PROJECT_VIEWPORT: WorkMapViewport = { offset: { x: 0, y: 0 }, scale: 0.35 }
const defaultStorage: WorkMapStorage = {
  getItem(key) {
    try { return typeof window === "undefined" ? null : window.localStorage.getItem(key) } catch { return null }
  },
  setItem(key, value) {
    try { if (typeof window !== "undefined") window.localStorage.setItem(key, value) } catch { /* presentation storage is best-effort */ }
  },
}

function sceneKey(scene: WorkMapSceneMode): string {
  return scene.kind === "constellation" ? "constellation" : `project::${scene.projectNodeID}`
}

function pinKey(node: GraphNode): string {
  return `${node.projectID}::${node.id}`
}

function asFilter(preferences: WorkMapPresentationPreferences): WorkMapFilter {
  return {
    timeRange: preferences.filter.timeRange,
    query: preferences.filter.query,
    statuses: new Set(preferences.filter.statuses),
    kinds: new Set(preferences.filter.kinds),
    projectID: preferences.filter.projectID,
    taskID: preferences.filter.taskID,
    agentID: preferences.filter.agentID,
    runnerID: preferences.filter.runnerID,
    gateID: preferences.filter.gateID,
  }
}

function toPreferences(filter: WorkMapFilter, constellationViewport: WorkMapViewport, projectViewports: Readonly<Record<string, WorkMapViewport>>, pins: Readonly<Record<string, WorkMapPoint>>): WorkMapPresentationPreferences {
  return {
    filter: { ...filter, statuses: [...filter.statuses], kinds: [...filter.kinds] },
    constellationViewport,
    projectViewports,
    pins,
  }
}

function pinsForProjection(projection: WorkMapProjection, pins: Readonly<Record<string, WorkMapPoint>>): Record<string, WorkMapPoint> {
  return Object.fromEntries(projection.nodes.flatMap(node => {
    const point = pins[pinKey(node)]
    return point && isFinitePoint(point) ? [[node.id, point] as const] : []
  }))
}

function finiteLayout(layout: WorkMapLayout): boolean {
  return Object.values(layout.positions).every(isFinitePoint)
}

function mergeLayout(projection: WorkMapProjection, scene: WorkMapSceneMode, pins: Readonly<Record<string, WorkMapPoint>>, prior: Readonly<Record<string, WorkMapPoint>> | undefined): WorkMapLayout {
  const canonical = canonicalWorkMapLayout(projection.nodes, scene, pinsForProjection(projection, pins))
  const positions = { ...canonical.positions }
  for (const [id, point] of Object.entries(prior ?? {})) {
    if (positions[id] && !canonical.pinnedNodeIDs.has(id) && isFinitePoint(point)) positions[id] = point
  }
  return { positions, pinnedNodeIDs: canonical.pinnedNodeIDs }
}

function sessionStatus(state: ControlPlaneSessionState, layoutStatus: WorkMapLayoutStatus): WorkMapController["status"] {
  if (layoutStatus === "paused") return { code: "layout_paused", copy: "Layout paused. Reset layout to continue." }
  switch (state.status) {
    case "loading": return { code: "loading", copy: "Loading the work map." }
    case "loaded": return { code: "loaded", copy: "Current control-plane snapshot." }
    case "reconciling": return { code: "reconciling", copy: "Refreshing the last confirmed work map." }
    case "stale": return { code: "stale", copy: "Showing the last confirmed work map while refresh is unavailable." }
    case "failed": return { code: "failed", copy: "Work map is unavailable. Try again." }
  }
}

/** Re-sample the injected clock only when the inputs that rebuild a projection change. */
function projectionTimestamp(clock: () => Date, _snapshot: ControlPlaneSessionState["snapshot"], _filter: WorkMapFilter | null, _expansion: WorkMapProjectionExpansion, _budget: WorkMapRenderBudget): Date {
  return clock()
}

function useBrowserPreferences(matchMediaOverride?: (query: string) => MediaQueryList): WorkMapBrowserPreferences {
  const query = useMemo(() => matchMediaOverride ?? (typeof window === "undefined" ? undefined : window.matchMedia?.bind(window)), [matchMediaOverride])
  const [preferences, setPreferences] = useState<WorkMapBrowserPreferences>(() => {
    if (!query) return defaultBrowserPreferences
    try {
      return {
        reducedMotion: query("(prefers-reduced-motion: reduce)").matches,
        increasedContrast: query("(prefers-contrast: more)").matches,
        reducedTransparency: query("(prefers-reduced-transparency: reduce)").matches,
      }
    } catch { return defaultBrowserPreferences }
  })

  useEffect(() => {
    if (!query) return
    const entries = [
      ["(prefers-reduced-motion: reduce)", "reducedMotion"],
      ["(prefers-contrast: more)", "increasedContrast"],
      ["(prefers-reduced-transparency: reduce)", "reducedTransparency"],
    ] as const
    const subscriptions = entries.map(([mediaQuery, property]) => {
      let media: MediaQueryList
      try { media = query(mediaQuery) } catch { return () => undefined }
      const listener: MediaListener = event => setPreferences(current => ({ ...current, [property]: event.matches }))
      if (typeof media.addEventListener === "function") media.addEventListener("change", listener)
      else if (typeof media.addListener === "function") media.addListener(listener)
      return () => {
        if (typeof media.removeEventListener === "function") media.removeEventListener("change", listener)
        else if (typeof media.removeListener === "function") media.removeListener(listener)
      }
    })
    return () => subscriptions.forEach(unsubscribe => unsubscribe())
  }, [query])

  return preferences
}

/**
 * Presentation-only Work Map coordinator. It reads immutable canonical data
 * from ControlPlaneSession and persists only filters, viewports, and pins.
 */
export function useWorkMapController(options: WorkMapControllerOptions): WorkMapController {
  const { session, storage = defaultStorage, now = () => new Date(), budget = DEFAULT_RENDER_BUDGET } = options
  const nowRef = useRef(now)
  nowRef.current = now
  const subscribeToSession = useCallback((listener: () => void) => session.subscribe(listener), [session])
  const readSession = useCallback(() => session.state, [session])
  const observedSession = useSyncExternalStore(subscribeToSession, readSession, readSession)
  const sessionOverrideRef = useRef<ControlPlaneSessionState | undefined>(options.sessionState)
  const [sessionOverride, setSessionOverride] = useState<ControlPlaneSessionState | undefined>(options.sessionState)
  const mounted = useRef(false)
  const currentSessionRef = useRef(session)
  const requestGeneration = useRef(0)
  currentSessionRef.current = session
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    sessionOverrideRef.current = options.sessionState
    setSessionOverride(options.sessionState)
  }, [options.sessionState])
  const currentSession = sessionOverride ?? observedSession
  const preferencesRef = useRef<WorkMapPresentationPreferences | null>(null)
  if (preferencesRef.current === null) preferencesRef.current = loadWorkMapPreferences(storage)
  const initialPreferences = preferencesRef.current
  const [filter, setFilter] = useState<WorkMapFilter>(() => asFilter(initialPreferences))
  const [scene, setScene] = useState<WorkMapSceneMode>({ kind: "constellation" })
  const [selectedNodeID, setSelectedNodeID] = useState<string | null>(null)
  const [keyboardFocusedNodeID, setKeyboardFocusedNodeID] = useState<string | null>(null)
  const [localFocusNodeID, setLocalFocusNodeID] = useState<string | null>(null)
  const [followedNodeID, setFollowedNodeID] = useState<string | null>(null)
  const [expansion, setExpansion] = useState<WorkMapProjectionExpansion>({ requestedGroupID: null })
  const expansionStack = useRef<WorkMapProjectionExpansion[]>([])
  const [pins, setPins] = useState<Readonly<Record<string, WorkMapPoint>>>(initialPreferences.pins)
  const [constellationViewport, setConstellationViewport] = useState<WorkMapViewport>(initialPreferences.constellationViewport)
  const [projectViewports, setProjectViewports] = useState<Readonly<Record<string, WorkMapViewport>>>(initialPreferences.projectViewports)
  const initialViewport = initialPreferences.constellationViewport
  const [viewport, setViewportState] = useState<WorkMapViewport>(initialViewport)
  const [viewportAutoFramed, setViewportAutoFramed] = useState(false)
  const [viewportPointerAnchor, setViewportPointerAnchor] = useState<WorkMapPoint>({ x: 0, y: 0 })
  const [layoutStatus, setLayoutStatus] = useState<WorkMapLayoutStatus>("ready")
  const checkpoints = useRef<Record<string, Readonly<Record<string, WorkMapPoint>>>>({})
  const lastFinite = useRef<WorkMapLayout>({ positions: {}, pinnedNodeIDs: new Set() })

  const preferences = useBrowserPreferences(options.matchMedia)
  const snapshot = currentSession.snapshot
  const sceneFilter = useMemo(() => {
    if (!snapshot || scene.kind === "constellation") return filter
    const project = snapshot.workMap.nodes.find(node => node.id === scene.projectNodeID && node.kind === "project")
    if (!project || (filter.projectID !== null && filter.projectID !== project.projectID)) return null
    return { ...filter, projectID: project.projectID }
  }, [filter, scene, snapshot])
  const projectionNow = useMemo(() => projectionTimestamp(nowRef.current, snapshot, sceneFilter, expansion, budget), [budget, expansion, sceneFilter, snapshot])
  const baseProjection = useMemo(() => snapshot && sceneFilter ? projectWorkMap(snapshot.workMap, sceneFilter, { requestedGroupID: null }, projectionNow, budget) : emptyProjection, [budget, projectionNow, sceneFilter, snapshot])
  const projection = useMemo(() => snapshot && sceneFilter ? projectWorkMap(snapshot.workMap, sceneFilter, expansion, projectionNow, budget) : emptyProjection, [budget, expansion, projectionNow, sceneFilter, snapshot])
  const [layout, setLayout] = useState<WorkMapLayout>(() => ({ positions: {}, pinnedNodeIDs: new Set() }))

  useEffect(() => {
    if (session.state.status !== "loading") return
    let active = true
    const generation = ++requestGeneration.current
    void session.load().finally(() => {
      if (!active || !mounted.current || currentSessionRef.current !== session || generation !== requestGeneration.current) return
      if (sessionOverrideRef.current !== undefined) setSessionOverride(session.state)
    })
    return () => { active = false }
  }, [session])

  const persistViewport = useCallback((next: WorkMapViewport, targetScene = scene) => {
    if (targetScene.kind === "constellation") setConstellationViewport(next)
    else setProjectViewports(current => ({ ...current, [sceneKey(targetScene)]: next }))
  }, [scene])

  const rebuildLayout = useCallback((reset = false) => {
    const key = sceneKey(scene)
    const next = mergeLayout(projection, scene, pins, reset ? undefined : checkpoints.current[key])
    if (!finiteLayout(next)) {
      setLayout(lastFinite.current)
      setLayoutStatus("paused")
      return
    }
    checkpoints.current[key] = next.positions
    lastFinite.current = next
    setLayout(next)
    setLayoutStatus("ready")
  }, [pins, projection, scene])

  useEffect(() => { rebuildLayout() }, [rebuildLayout])

  useEffect(() => {
    const requestedGroupID = expansion.requestedGroupID
    if (!requestedGroupID) return
    if (!baseProjection.expansionMembers.has(requestedGroupID)) {
      expansionStack.current = []
      setExpansion({ requestedGroupID: null })
      return
    }
    if (expansionStack.current.some(entry => entry.requestedGroupID !== null && !baseProjection.expansionMembers.has(entry.requestedGroupID))) {
      // Nested aggregate identities are projection-local. If any ancestor vanished,
      // discard the history rather than offering an Escape route to a phantom group.
      expansionStack.current = []
    }
  }, [baseProjection, expansion.requestedGroupID])

  useEffect(() => {
    const ids = projection.nodeIDs
    if (selectedNodeID && !ids.has(selectedNodeID)) setSelectedNodeID(null)
    if (keyboardFocusedNodeID && !ids.has(keyboardFocusedNodeID)) setKeyboardFocusedNodeID(null)
    if (localFocusNodeID && !ids.has(localFocusNodeID)) setLocalFocusNodeID(null)
    if (followedNodeID && !ids.has(followedNodeID)) setFollowedNodeID(null)
    const focusedProjectStillExists = scene.kind !== "project" || snapshot?.workMap.nodes.some(node => node.id === scene.projectNodeID && node.kind === "project")
    if (scene.kind === "project" && !focusedProjectStillExists) {
      setScene({ kind: "constellation" })
      setViewportState(constellationViewport)
      setExpansion({ requestedGroupID: null })
      expansionStack.current = []
      setLocalFocusNodeID(null)
      setFollowedNodeID(null)
    }
  }, [constellationViewport, followedNodeID, keyboardFocusedNodeID, localFocusNodeID, projection.nodeIDs, scene, selectedNodeID, snapshot])

  useEffect(() => {
    saveWorkMapPreferences(storage, toPreferences(filter, constellationViewport, projectViewports, pins))
  }, [constellationViewport, filter, pins, projectViewports, storage])

  const currentNode = useCallback((nodeID: string | null): GraphNode | undefined => nodeID ? projection.nodes.find(node => node.id === nodeID) : undefined, [projection.nodes])
  const renderedProjection = useMemo(() => {
    if (scene.kind === "constellation") {
      const nodes = projection.nodes.filter(node => node.kind === "project")
      const ids = new Set(nodes.map(node => node.id))
      return { ...projection, nodes, edges: projection.edges.filter(edge => ids.has(edge.sourceID) && ids.has(edge.targetID)), nodeIDs: ids }
    }
    if (!localFocusNodeID) return projection
    const visible = new Set([localFocusNodeID])
    for (const edge of projection.edges) if (edge.sourceID === localFocusNodeID) visible.add(edge.targetID); else if (edge.targetID === localFocusNodeID) visible.add(edge.sourceID)
    return { ...projection, nodes: projection.nodes.filter(node => visible.has(node.id)), edges: projection.edges.filter(edge => visible.has(edge.sourceID) && visible.has(edge.targetID)), nodeIDs: visible }
  }, [localFocusNodeID, projection, scene.kind])

  useEffect(() => {
    if (!followedNodeID || currentSession.status !== "loaded" || !renderedProjection.nodeIDs.has(followedNodeID)) return
    const position = layout.positions[followedNodeID]
    if (!position || !isFinitePoint(position)) return
    const scale = normaliseViewport(viewport).scale
    const next = { offset: { x: -position.x * scale, y: -position.y * scale }, scale }
    if (viewport.offset.x === next.offset.x && viewport.offset.y === next.offset.y && viewport.scale === next.scale) return
    setViewportState(next)
    persistViewport(next)
  }, [currentSession.status, followedNodeID, layout.positions, persistViewport, renderedProjection.nodeIDs, viewport])

  const select = useCallback((nodeID: string | null) => {
    if (nodeID === null || projection.nodeIDs.has(nodeID)) {
      setSelectedNodeID(nodeID)
      setKeyboardFocusedNodeID(nodeID)
    }
  }, [projection.nodeIDs])
  const establishKeyboardFocus = useCallback((nodeID: string | null) => {
    if (nodeID === null || (projection.nodeIDs.has(nodeID) && layout.positions[nodeID])) {
      setKeyboardFocusedNodeID(nodeID)
      setSelectedNodeID(nodeID)
    }
  }, [layout.positions, projection.nodeIDs])
  const moveSelection = useCallback((direction: WorkMapNavigationDirection): boolean => {
    if (!keyboardFocusedNodeID) return false
    const destination = keyboardDestination(keyboardFocusedNodeID, direction, layout.positions, projection.edges)
    if (!destination) return false
    establishKeyboardFocus(destination)
    return true
  }, [establishKeyboardFocus, keyboardFocusedNodeID, layout.positions, projection.edges])

  const focusProject = useCallback((projectNodeID: string): boolean => {
    const project = currentNode(projectNodeID)
    if (!project || project.kind !== "project") return false
    persistViewport(viewport)
    const nextScene: WorkMapSceneMode = { kind: "project", projectNodeID }
    const savedViewport = projectViewports[sceneKey(nextScene)]
    setScene(nextScene)
    setViewportAutoFramed(!savedViewport)
    setViewportState(savedViewport ?? DEFAULT_PROJECT_VIEWPORT)
    setSelectedNodeID(projectNodeID)
    setLocalFocusNodeID(null)
    setFollowedNodeID(null)
    setExpansion({ requestedGroupID: null })
    expansionStack.current = []
    return true
  }, [currentNode, persistViewport, projectViewports, viewport])

  const focus = useCallback((requestedID?: string): boolean => {
    const nodeID = requestedID ?? selectedNodeID
    const node = currentNode(nodeID)
    if (!node) return false
    setSelectedNodeID(node.id)
    if (scene.kind === "constellation" && node.kind === "project") return focusProject(node.id)
    if (scene.kind === "project" && (node.kind === "history_group" || node.kind === "overflow_group")) {
      if (expansion.requestedGroupID !== node.id) {
        if (expansion.requestedGroupID) expansionStack.current.push(expansion)
        setExpansion({ requestedGroupID: node.id })
      }
      return true
    }
    setLocalFocusNodeID(node.id)
    return true
  }, [currentNode, expansion, focusProject, scene.kind, selectedNodeID])

  const showFullProject = useCallback(() => {
    setLocalFocusNodeID(null)
    setExpansion({ requestedGroupID: null })
    expansionStack.current = []
  }, [])

  const handleEscape = useCallback(() => {
    if (followedNodeID) { setFollowedNodeID(null); return }
    if (localFocusNodeID) { setLocalFocusNodeID(null); return }
    if (expansion.requestedGroupID) { setExpansion(expansionStack.current.pop() ?? { requestedGroupID: null }); return }
    if (scene.kind === "project") {
      persistViewport(viewport)
      setScene({ kind: "constellation" })
      setViewportState(constellationViewport)
      setViewportAutoFramed(false)
      setSelectedNodeID(null)
      setKeyboardFocusedNodeID(null)
    }
  }, [constellationViewport, expansion.requestedGroupID, followedNodeID, localFocusNodeID, persistViewport, scene.kind, viewport])

  const setFilterAndPersist = useCallback((next: WorkMapFilter) => setFilter({ ...next, statuses: new Set(next.statuses), kinds: new Set(next.kinds) }), [])
  const updateFilter = useCallback((update: Parameters<WorkMapController["updateFilter"]>[0]) => {
    setFilter(current => ({ ...current, ...update, statuses: update.statuses ? new Set(update.statuses) : current.statuses, kinds: update.kinds ? new Set(update.kinds) : current.kinds }))
  }, [])
  const clearFilters = useCallback(() => setFilterAndPersist(DEFAULT_WORK_MAP_FILTER), [setFilterAndPersist])

  const setViewport = useCallback((next: WorkMapViewport) => {
    setFollowedNodeID(null)
    setViewportAutoFramed(false)
    const safe = normaliseViewport(next)
    setViewportState(safe)
    persistViewport(safe)
  }, [persistViewport])
  const panViewport = useCallback((translation: WorkMapPoint) => setViewport(viewportAfterPan(viewport, translation)), [setViewport, viewport])
  const zoomViewport = useCallback((factor: number, anchor: WorkMapPoint = { x: 0, y: 0 }) => setViewport(viewportAfterZoom(viewport, factor, anchor)), [setViewport, viewport])
  const recordViewportPointerAnchor = useCallback((anchor: WorkMapPoint) => { if (isFinitePoint(anchor)) setViewportPointerAnchor(anchor) }, [])
  const recenterViewport = useCallback(() => {
    if (scene.kind !== "project") { setViewport(DEFAULT_WORK_MAP_VIEWPORT); return }
    setFollowedNodeID(null)
    setViewportAutoFramed(true)
    setViewportState(DEFAULT_PROJECT_VIEWPORT)
    setProjectViewports(current => {
      const { [sceneKey(scene)]: _, ...remaining } = current
      return remaining
    })
  }, [scene, setViewport])
  const frameViewport = useCallback((next: WorkMapViewport) => {
    if (!viewportAutoFramed || scene.kind !== "project") return
    const safe = normaliseViewport(next)
    setViewportState(current => current.offset.x === safe.offset.x && current.offset.y === safe.offset.y && current.scale === safe.scale ? current : safe)
  }, [scene.kind, viewportAutoFramed])

  const pin = useCallback((nodeID: string) => {
    const node = currentNode(nodeID), point = layout.positions[nodeID]
    if (!node || !point || !isFinitePoint(point)) return
    setPins(current => ({ ...current, [pinKey(node)]: point }))
  }, [currentNode, layout.positions])
  const unpin = useCallback((nodeID: string) => {
    const node = currentNode(nodeID)
    if (!node) return
    setPins(current => { const next = { ...current }; delete next[pinKey(node)]; return next })
  }, [currentNode])

  const followSelected = useCallback(() => {
    if (selectedNodeID && layout.positions[selectedNodeID]) { setViewportAutoFramed(false); setFollowedNodeID(selectedNodeID) }
  }, [layout.positions, selectedNodeID])
  const stopFollowing = useCallback(() => setFollowedNodeID(null), [])
  const commitLayout = useCallback((positions: Readonly<Record<string, WorkMapPoint>>, stopFollowing: boolean) => {
    if (stopFollowing) setFollowedNodeID(null)
    if (!Object.values(positions).every(isFinitePoint)) {
      setLayout(lastFinite.current)
      setLayoutStatus("paused")
      return
    }
    const pinnedUpdates = Object.fromEntries(projection.nodes.flatMap(node => {
      const point = positions[node.id]
      return layout.pinnedNodeIDs.has(node.id) && point ? [[pinKey(node), point] as const] : []
    }))
    if (Object.keys(pinnedUpdates).length > 0) setPins(current => ({ ...current, ...pinnedUpdates }))
    const next: WorkMapLayout = { positions, pinnedNodeIDs: layout.pinnedNodeIDs }
    checkpoints.current[sceneKey(scene)] = positions
    lastFinite.current = next
    setLayout(next)
    setLayoutStatus("ready")
  }, [layout.pinnedNodeIDs, projection.nodes, scene])
  const checkpointLayout = useCallback((positions: Readonly<Record<string, WorkMapPoint>>) => commitLayout(positions, true), [commitLayout])
  const applyConfirmedLayout = useCallback((positions: Readonly<Record<string, WorkMapPoint>>) => commitLayout(positions, false), [commitLayout])
  const resetLayout = useCallback(() => {
    const visibleProjectIDs = new Set(projection.nodes.map(node => node.projectID))
    setPins(current => Object.fromEntries(Object.entries(current).filter(([key]) => ![...visibleProjectIDs].some(projectID => key.startsWith(`${projectID}::`)))))
    checkpoints.current[sceneKey(scene)] = {}
    setLayoutStatus("ready")
    const next = mergeLayout(projection, scene, {}, undefined)
    lastFinite.current = next
    setLayout(next)
  }, [projection, scene])

  const syncSession = useCallback(() => {
    if (mounted.current && currentSessionRef.current === session && sessionOverrideRef.current !== undefined) setSessionOverride(session.state)
  }, [session])
  const retry = useCallback(async () => {
    const generation = ++requestGeneration.current
    await session.retry()
    if (!mounted.current || currentSessionRef.current !== session || generation !== requestGeneration.current) return
    if (sessionOverrideRef.current !== undefined) setSessionOverride(session.state)
  }, [session])
  const selectedNode = currentNode(selectedNodeID) ?? null
  const followedNode = currentNode(followedNodeID) ?? null
  const hasActiveFilters = filter.timeRange !== DEFAULT_WORK_MAP_FILTER.timeRange || filter.query !== "" || filter.statuses.size > 0 || filter.kinds.size > 0 || filter.projectID !== null || filter.taskID !== null || filter.agentID !== null || filter.runnerID !== null || filter.gateID !== null

  return {
    scene, projection, renderedProjection, layout, layoutStatus, selectedNodeID, selectedNode, localFocusNodeID, followedNodeID, followedNode, keyboardFocusedNodeID, hasActiveFilters, canResetLayout: layoutStatus === "paused" || layout.pinnedNodeIDs.size > 0, expansion, filter, projectionNow, viewport, isViewportAutoFramed: viewportAutoFramed, viewportPointerAnchor, preferences,
    status: sessionStatus(currentSession, layoutStatus), sessionState: currentSession,
    select, establishKeyboardFocus, moveSelection, focus, focusProject, showFullProject, handleEscape, setFilter: setFilterAndPersist, updateFilter, clearFilters,
    setViewport, panViewport, zoomViewport, recordViewportPointerAnchor, recenterViewport, frameViewport, pin, unpin, followSelected, stopFollowing, checkpointLayout, applyConfirmedLayout, resetLayout,
    syncSession, retry,
  }
}
