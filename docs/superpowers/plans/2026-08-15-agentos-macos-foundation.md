# AgentOS macOS Foundation Plan

**Date:** 2026-08-15

**Status:** Foundation implemented

## Product interpretation

The native macOS application is the first control-centre client for the approved Personal AgentOS V1 domain. It does not replace the always-on API, Postgres, Temporal worker, runner gateway, or remote runners described by the specification. Preview data is intentionally local while those service contracts are built.

## First vertical slice

1. Establish a reproducible SwiftPM macOS application and local Run action.
2. Represent tasks, run states, evidence, inbox items, runners, and projects as explicit domain models.
3. Provide a native sidebar-detail control centre with overview, inbox, task, runner, and project surfaces.
4. Make human-only authority boundaries and `UNKNOWN` evidence visible rather than inferring readiness.
5. Allow creation of a local draft task as the first bounded interaction.

## State ownership

- `AgentOSStore` owns app-wide preview data and will become the API-backed repository boundary.
- `ContentView` owns per-window sidebar selection through `@SceneStorage`.
- Feature views own only ephemeral local selection and form state.
- The server remains authoritative once API integration begins.

## Next implementation seams

1. Define the versioned API contract for projects, tasks, runs, inbox messages, evidence, and runners.
2. Replace preview fixtures with an API client and observable repository while preserving view inputs.
3. Implement task admission and frozen-contract review before runner dispatch.
4. Add the task timeline and evidence artifact inspection surface.
5. Build the Postgres and Temporal-backed vertical slice, followed by a synthetic repository end-to-end proof.
