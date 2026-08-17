import { describe, expect, it } from "vitest"

import { createControlPlaneRepository } from "./create-control-plane-repository"

describe("createControlPlaneRepository", () => {
  it.each([
    ["factory_shadow", "factory_shadow_fixture"],
    ["work_map_budget", "work_map_budget_fixture"],
  ] as const)("selects the explicit %s fixture", async (mode, sourceKind) => {
    const repository = createControlPlaneRepository(mode)

    await expect(repository.loadSnapshot(new AbortController().signal)).resolves.toMatchObject({
      source: { kind: sourceKind },
    })
  })

  it("rejects unknown modes instead of falling back to a fixture", () => {
    expect(() => createControlPlaneRepository("malformed_live_source")).toThrow("Unknown control plane fixture mode")
  })
})
