import { act, render, renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { createWorkMapBudgetFixture } from "@/data/control-plane-fixtures"
import { FixtureControlPlaneRepository } from "@/repositories/fixture-control-plane-repository"
import { ControlPlaneSession } from "@/repositories/control-plane-session"
import { WorkMapView } from "./WorkMapView"
import {
  DEFAULT_RENDER_BUDGET,
  DEFAULT_WORK_MAP_FILTER,
  projectWorkMap,
} from "./domain/projection"
import { useWorkMapController } from "./use-work-map-controller"

const FIXED_NOW = new Date("2026-08-17T12:00:00.000Z")
const NO_EXPANSION = { requestedGroupID: null }
const EXPECTED_NODE_KINDS = new Set([
  "project",
  "shadow_ticket",
  "task_run",
  "agent_attempt",
  "gate",
  "artifact",
  "runner",
  "human_input",
])
const EXPECTED_RELATIONSHIPS = new Set([
  "contains",
  "executes",
  "delegates_to",
  "evaluates",
  "produces",
  "blocks",
  "waits_on",
  "hands_off_to",
])

function storage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  }
}

describe("Work Map budget acceptance", () => {
  it("renders the fixed synthetic 250-node, 500-edge budget without dangling edges", async () => {
    const fixture = createWorkMapBudgetFixture()
    const result = projectWorkMap(
      fixture.workMap,
      DEFAULT_WORK_MAP_FILTER,
      NO_EXPANSION,
      FIXED_NOW,
      DEFAULT_RENDER_BUDGET,
    )

    // This catches a fixture or projector change that silently drops the
    // acceptance boundary, a relationship shape, or a semantic graph node.
    expect(fixture.source.kind).toBe("work_map_budget_fixture")
    expect(new Set(fixture.workMap.nodes.map(node => node.kind))).toEqual(EXPECTED_NODE_KINDS)
    expect(new Set(fixture.workMap.edges.map(edge => edge.relationship))).toEqual(EXPECTED_RELATIONSHIPS)
    expect(result.nodes).toHaveLength(250)
    expect(result.edges).toHaveLength(500)

    const sourceNodeIDs = new Set(fixture.workMap.nodes.map(node => node.id))
    for (const edge of fixture.workMap.edges) {
      expect(sourceNodeIDs).toContain(edge.sourceID)
      expect(sourceNodeIDs).toContain(edge.targetID)
    }
    for (const edge of result.edges) {
      expect(result.nodeIDs).toContain(edge.sourceID)
      expect(result.nodeIDs).toContain(edge.targetID)
    }

    const session = new ControlPlaneSession(new FixtureControlPlaneRepository("work_map_budget"))
    await act(async () => session.load())
    const { result: controller } = renderHook(() => useWorkMapController({
      session,
      storage: storage(),
      now: () => FIXED_NOW,
    }))
    const project = controller.current.projection.nodes.find(node => node.kind === "project")
    expect(project).toBeDefined()
    act(() => controller.current.focusProject(project!.id))

    const { container } = render(<WorkMapView controller={controller.current} />)
    const nodeButtons = container.querySelectorAll<HTMLButtonElement>("button[data-work-map-node-id]")
    const canvases = container.querySelectorAll<SVGSVGElement>("svg.work-map-canvas[aria-hidden='true'][focusable='false']")
    const canvasEdges = container.querySelectorAll(".work-map-canvas [data-testid^='work-map-edge-']")

    expect(nodeButtons).toHaveLength(250)
    expect([...nodeButtons].every(button => button.type === "button" && button.hasAttribute("aria-label"))).toBe(true)
    expect(canvases).toHaveLength(1)
    expect(canvasEdges).toHaveLength(500)
  })
})
