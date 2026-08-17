import type { ControlPlaneRepository } from "./control-centre-repository"
import {
  FixtureControlPlaneRepository,
  type ControlPlaneFixtureMode,
} from "./fixture-control-plane-repository"

export function createControlPlaneRepository(mode: string): ControlPlaneRepository {
  if (mode !== "factory_shadow" && mode !== "work_map_budget") {
    throw new Error(`Unknown control plane fixture mode: ${mode}`)
  }

  return new FixtureControlPlaneRepository(mode satisfies ControlPlaneFixtureMode)
}
