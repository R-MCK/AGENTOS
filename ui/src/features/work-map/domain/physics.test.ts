import { describe, expect, it } from "vitest";
import { classifyDrag, scenePointFromClient, viewportAfterZoom, WORK_MAP_MOTION } from "./geometry";
import { recoverFinitePositions, releaseVelocity, resolveDrag, springPosition } from "./physics";

describe("Work Map physics", () => {
  it("uses client coordinates once, keeps a zoom anchor fixed, and clamps scale", () => {
    const viewport = { offset: { x: 100, y: 50 }, scale: 1 };
    const anchor = { x: 300, y: 250 };
    const zoomed = viewportAfterZoom(viewport, 4, anchor);

    expect(scenePointFromClient(anchor, viewport)).toEqual({ x: 200, y: 200 });
    expect(zoomed.scale).toBe(2.5);
    expect(scenePointFromClient(anchor, zoomed)).toEqual({ x: 200, y: 200 });
    expect(viewportAfterZoom(viewport, 0.01, anchor).scale).toBe(0.35);
    expect(classifyDrag({ x: 7.99, y: 0 })).toBe("click");
    expect(classifyDrag({ x: 8, y: 0 })).toBe("drag");
  });

  it("moves only connected eligible neighbours by at most 24 points and rejects non-finite input", () => {
    const layout = { positions: { moving: { x: 0, y: 0 }, neighbour: { x: 90, y: 0 }, pinned: { x: 80, y: 0 }, anchor: { x: 70, y: 0 } }, pinnedNodeIDs: new Set(["pinned"]) };
    const result = resolveDrag({ draggedID: "moving", target: { x: 40, y: 10 }, layout, edges: [{ sourceID: "moving", targetID: "neighbour" }, { sourceID: "moving", targetID: "pinned" }, { sourceID: "moving", targetID: "anchor" }], visibleNodeIDs: new Set(Object.keys(layout.positions)), taskAnchorIDs: new Set(["anchor"]) });
    const dx = result.positions.neighbour!.x - layout.positions.neighbour.x;
    const dy = result.positions.neighbour!.y - layout.positions.neighbour.y;
    const invalid = resolveDrag({ ...{ draggedID: "moving", layout, edges: [], visibleNodeIDs: new Set(Object.keys(layout.positions)), taskAnchorIDs: new Set<string>() }, target: { x: Number.NaN, y: 1 } });

    expect(result.positions.moving).toEqual({ x: 40, y: 10 });
    expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(WORK_MAP_MOTION.neighbourMaximumStep);
    expect(result.positions.pinned).toEqual(layout.positions.pinned);
    expect(result.positions.anchor).toEqual(layout.positions.anchor);
    expect(invalid).toEqual({ positions: layout.positions, affectedNodeIDs: new Set<string>() });
  });

  it("caps release projection to a finite 240-point vector", () => {
    const release = releaseVelocity({ x: 0, y: 0 }, { x: 1_000, y: 1_000 });

    expect(Math.hypot(release.x, release.y)).toBeCloseTo(WORK_MAP_MOTION.maximumReleaseProjection);
    expect(releaseVelocity({ x: Number.NaN, y: 0 }, { x: 1, y: 1 })).toEqual({ x: 0, y: 0 });
  });

  it("recovers every spring failure to the last finite current position or canonical origin", () => {
    const current = { x: 10, y: 20 };
    const cases = [
      springPosition(current, { x: Number.NaN, y: 0 }, { x: 0, y: 0 }, 0.1),
      springPosition(current, { x: 0, y: 0 }, { x: Infinity, y: 0 }, 0.1),
      springPosition(current, { x: 0, y: 0 }, { x: 0, y: 0 }, Number.NaN),
      springPosition(current, { x: 0, y: 0 }, { x: 0, y: 0 }, Infinity),
      springPosition({ x: Number.NEGATIVE_INFINITY, y: 20 }, { x: Number.POSITIVE_INFINITY, y: 0 }, { x: 0, y: 0 }, 0.1),
    ];

    expect(cases.slice(0, 4)).toEqual([current, current, current, current]);
    expect(cases[4]).toEqual({ x: 0, y: 0 });
    expect(cases.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
  });

  it("replaces every non-finite layout coordinate with a finite fallback", () => {
    const recovered = recoverFinitePositions({ good: { x: 1, y: 2 }, nan: { x: Number.NaN, y: 3 }, infinite: { x: Infinity, y: Number.NEGATIVE_INFINITY } }, { x: 8, y: 9 });
    const canonical = recoverFinitePositions({ invalid: { x: Number.NaN, y: 0 } }, { x: Infinity, y: 0 });

    expect(recovered).toEqual({ good: { x: 1, y: 2 }, nan: { x: 8, y: 9 }, infinite: { x: 8, y: 9 } });
    expect(canonical).toEqual({ invalid: { x: 0, y: 0 } });
    expect(Object.values(recovered).every(point => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
  });
});
