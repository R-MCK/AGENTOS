import { describe, expect, it } from "vitest";
import type {
  ControlPlaneEventPageV1,
  OpaqueDigestV1,
  OpaqueIdentifierV1,
  ControlPlaneSnapshotV1,
  ShadowTicketV1,
  TaskRunNodeV1,
  WorkMapEdgeV1,
} from "../../src/domain/control-plane-read-model.js";
import {
  CONTROL_PLANE_EVENT_PAGE_LIMIT,
  CONTROL_PLANE_FINDING_CODES,
  CONTROL_PLANE_MEDIA_TYPE,
  CONTROL_PLANE_MAX_TEXT_LENGTH,
  CONTROL_PLANE_SOURCE_EDGE_LIMIT,
  CONTROL_PLANE_SOURCE_NODE_LIMIT,
  opaqueDigestV1,
  opaqueIdentifierV1,
  WORK_MAP_RENDER_BUDGET,
  WORK_MAP_RELATIONSHIPS,
} from "../../src/domain/control-plane-read-model.js";

describe("control plane V1 read model contract", () => {
  it("pins the versioned media type and graph/event budgets", () => {
    expect(CONTROL_PLANE_MEDIA_TYPE).toBe("application/vnd.agentos.control-plane+json;v=1");
    expect(WORK_MAP_RENDER_BUDGET).toEqual({ maxNodes: 250, maxEdges: 500 });
    expect(CONTROL_PLANE_EVENT_PAGE_LIMIT).toBe(250);
    expect(CONTROL_PLANE_SOURCE_NODE_LIMIT).toBe(1_000);
    expect(CONTROL_PLANE_SOURCE_EDGE_LIMIT).toBe(2_000);
    expect(CONTROL_PLANE_MAX_TEXT_LENGTH).toBe(500);
  });

  it("allows unavailable shadow counts without treating them as proved zero", () => {
    const counters: ControlPlaneSnapshotV1["counters"] = {
      shadowCandidates: null,
      shadowHeld: null,
      shadowNeedsAttention: null,
      activeTasks: null,
      readyForHuman: null,
      onlineRunners: null,
    };
    expect(counters.shadowCandidates).toBeNull();
  });

  it("keeps work map relationships closed", () => {
    const relationships: readonly WorkMapEdgeV1["relationship"][] = WORK_MAP_RELATIONSHIPS;
    expect(relationships).toEqual([
      "contains",
      "executes",
      "delegates_to",
      "evaluates",
      "produces",
      "blocks",
      "waits_on",
      "hands_off_to",
    ]);
  });

  it("keeps finding codes closed to the current factory vocabulary", () => {
    expect(CONTROL_PLANE_FINDING_CODES).toEqual([
      "active_dependency",
      "admission_not_dispatchable",
      "branch_owner",
      "capacity_exhausted",
      "policy_evidence_unavailable",
      "predicted_path_overlap",
      "required_evidence_missing",
      "semantic_overlap",
    ]);
  });

  it("models an invalidation-only event page without a payload escape hatch", () => {
    const page: ControlPlaneEventPageV1 = {
      schema: "agentos.control-plane.events",
      version: 1,
      after: 4,
      nextAfter: 5,
      hasMore: false,
      gapDetected: false,
      reconnectRequired: false,
      events: [{ sequence: 5, occurredAt: "2026-08-17T09:00:00.000Z", kind: "projection_invalidated" }],
    };

    expect(page.events[0]?.kind).toBe("projection_invalidated");
  });

  it("keeps shadow would-dispatch distinct from operational task runs", () => {
    const shadow: ShadowTicketV1 = {
      id: opaqueIdentifierV1("a".repeat(64)),
      identifier: "FIL-123",
      title: "Read-only shadow candidate",
      stage: "shadow_would_dispatch",
      outcome: "PASS",
      observedAt: "2026-08-17T09:00:00.000Z",
      findings: [],
    };
    expect(shadow.stage).toBe("shadow_would_dispatch");

    const invalidRun: TaskRunNodeV1 = {
      id: opaqueIdentifierV1("b".repeat(64)),
      kind: "task_run",
      projectID: opaqueIdentifierV1("d".repeat(64)),
      parentID: opaqueIdentifierV1("d".repeat(64)),
      updatedAt: null,
      label: "Not a real run",
      details: {
        runID: opaqueIdentifierV1("c".repeat(64)),
        // @ts-expect-error A hypothetical shadow disposition is not an operational run stage.
        stage: "shadow_would_dispatch",
        outcome: "PASS",
      },
    };
    expect(invalidRun).toBeDefined();
  });

  it("brands opaque IDs and rejects raw Linear IDs in dependencies", () => {
    const rawLinearID = "FIL-123";
    // @ts-expect-error Raw source identifiers cannot be transport opaque identifiers.
    const invalidOpaqueIdentifier: OpaqueIdentifierV1 = rawLinearID;
    // @ts-expect-error Even a hex string must be branded before transport use.
    const invalidOpaqueDigest: OpaqueDigestV1 = "a".repeat(64);

    const ticket: ShadowTicketV1 = {
      id: opaqueIdentifierV1("d".repeat(64)),
      identifier: "FIL-123",
      title: "Shadow candidate",
      stage: "shadow_would_dispatch",
      outcome: "PASS",
      observedAt: "2026-08-17T09:00:00.000Z",
      findings: [],
    };

    // @ts-expect-error Dependencies must use opaque relation IDs, not Linear identifiers.
    const invalidDependencies: ShadowTicketV1 = { ...ticket, dependencies: [rawLinearID] };
    expect(invalidOpaqueIdentifier).toBeDefined();
    expect(invalidOpaqueDigest).toBeDefined();
    expect(invalidDependencies).toBeDefined();
  });

  it("constructs only lowercase 64-character SHA-256 opaque values", () => {
    const valid = "a".repeat(64);
    expect(opaqueIdentifierV1(valid)).toBe(valid);
    expect(opaqueDigestV1(valid)).toBe(valid);

    for (const invalid of [
      "FIL-123",
      "A".repeat(64),
      "g".repeat(64),
      "a".repeat(63),
      "a".repeat(65),
    ]) {
      expect(() => opaqueIdentifierV1(invalid)).toThrow(/lowercase 64-character SHA-256 hex/);
      expect(() => opaqueDigestV1(invalid)).toThrow(/lowercase 64-character SHA-256 hex/);
    }
  });

  it("independently rejects run, PR, and runner fields on shadow tickets", () => {
    const ticket: ShadowTicketV1 = {
      id: opaqueIdentifierV1("e".repeat(64)),
      identifier: "FIL-123",
      title: "Shadow candidate",
      stage: "shadow_would_dispatch",
      outcome: "PASS",
      observedAt: "2026-08-17T09:00:00.000Z",
      findings: [],
    };

    // @ts-expect-error Shadow tickets cannot carry an operational run ID.
    const withRunID: ShadowTicketV1 = { ...ticket, runID: opaqueIdentifierV1("f".repeat(64)) };
    // @ts-expect-error Shadow tickets cannot carry a pull request URL.
    const withPullRequestURL: ShadowTicketV1 = { ...ticket, pullRequestURL: "https://example.test/pr/1" };
    // @ts-expect-error Shadow tickets cannot carry a runner ID.
    const withRunnerID: ShadowTicketV1 = { ...ticket, runnerID: opaqueIdentifierV1("0".repeat(64)) };

    expect(withRunID).toBeDefined();
    expect(withPullRequestURL).toBeDefined();
    expect(withRunnerID).toBeDefined();
  });
});
