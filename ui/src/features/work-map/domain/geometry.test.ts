import { describe, expect, it } from "vitest"

import { canvasSizeForViewport, fitViewportToPositions, intersectsViewport, nodeScreenBounds } from "./geometry"

describe("Work Map presentation geometry", () => {
  it("uses one scale for canvas dimensions and transformed semantic-node bounds", () => {
    const stage = { width: 361, height: 464 }
    const viewport = fitViewportToPositions({ project: { x: -400, y: 0 }, ticket: { x: 400, y: 0 } }, stage)
    const canvas = canvasSizeForViewport(stage, viewport.scale)

    expect(viewport.scale).toBeGreaterThanOrEqual(0.35)
    expect(canvas).toEqual({ width: Math.round(stage.width / viewport.scale), height: Math.round(stage.height / viewport.scale) })
    expect(intersectsViewport(nodeScreenBounds({ x: -400, y: 0 }, stage, viewport), stage)).toBe(true)
    expect(intersectsViewport(nodeScreenBounds({ x: 400, y: 0 }, stage, viewport), stage)).toBe(true)
  })
})
