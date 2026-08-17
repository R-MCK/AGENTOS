import { describe, expect, it } from "vitest";
import golden from "../fixtures/control-plane-v1.shadow.json" with { type: "json" };
import {
  CONTROL_PLANE_SOURCE_EDGE_LIMIT,
  CONTROL_PLANE_SOURCE_NODE_LIMIT,
  type ControlPlaneSnapshotV1,
} from "../../src/domain/control-plane-read-model.js";

describe("control-plane V1 golden contract fixture", () => {
  it("remains a safe server-owned shadow-only snapshot", () => {
    const snapshot = golden as unknown as ControlPlaneSnapshotV1;

    expect(snapshot).toMatchObject({
      schema: "agentos.control-plane",
      version: 1,
      source: { kind: "factory_shadow_fixture", scope: "filecopia", authority: "read_only" },
      availability: {
        operationalRuns: "not_implemented",
        attempts: "not_implemented",
        evidence: "not_implemented",
        artifacts: "not_implemented",
        runners: "not_observed",
        humanInput: "not_implemented",
      },
    });
    expect(snapshot.workMap.nodes).toHaveLength(2);
    expect(snapshot.workMap.edges).toHaveLength(1);
    expect(snapshot.workMap.nodes.length).toBeLessThanOrEqual(CONTROL_PLANE_SOURCE_NODE_LIMIT);
    expect(snapshot.workMap.edges.length).toBeLessThanOrEqual(CONTROL_PLANE_SOURCE_EDGE_LIMIT);
    expect(snapshot.workMap.nodes.map(node => node.kind)).toEqual(["project", "shadow_ticket"]);
    expect(snapshot.projects).toEqual([expect.objectContaining({ defaultBranch: null })]);
  });
});
