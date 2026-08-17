import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseControlPlaneSnapshot } from "@/domain/control-plane-v1";
import {
  createShadowControlPlaneFixture,
  createWorkMapBudgetFixture,
} from "./control-plane-fixtures";

describe("control-plane fixtures", () => {
  it("creates an honest FileCopia shadow fixture with no operational records", () => {
    const snapshot = parseControlPlaneSnapshot(createShadowControlPlaneFixture());

    expect(snapshot.source.kind).toBe("factory_shadow_fixture");
    expect(snapshot.projects[0]?.defaultBranch).toBeNull();
    expect(snapshot.workMap.nodes.map(node => node.kind)).toEqual(["project", "shadow_ticket"]);
    expect(snapshot.availability).toMatchObject({
      operationalRuns: "not_implemented",
      attempts: "not_implemented",
      evidence: "not_implemented",
      artifacts: "not_implemented",
      runners: "not_observed",
      humanInput: "not_implemented",
    });
    expect(snapshot).toEqual(JSON.parse(readFileSync(
      resolve(process.cwd(), "../server/test/fixtures/control-plane-v1.shadow.json"),
      "utf8",
    )));
  });

  it("creates the deterministic synthetic source budget for the later exact projection", () => {
    const snapshot = parseControlPlaneSnapshot(createWorkMapBudgetFixture());

    expect(snapshot.source.kind).toBe("work_map_budget_fixture");
    expect(snapshot.workMap.nodes).toHaveLength(250);
    expect(snapshot.workMap.edges).toHaveLength(500);
    expect(snapshot.workMap.nodes.every(node => node.projectID === snapshot.projects[0]!.id)).toBe(true);
    expect(snapshot.workMap.nodes.every(node => node.kind === "project" ? node.parentID === null : node.parentID !== null)).toBe(true);
    expect(snapshot.workMap.nodes.every(node => node.updatedAt !== undefined)).toBe(true);
    expect(new Set(snapshot.workMap.nodes.map(node => node.kind))).toEqual(new Set([
      "project", "shadow_ticket", "task_run", "agent_attempt", "gate", "artifact", "runner", "human_input",
    ]));
    expect(snapshot.availability).toMatchObject({
      operationalRuns: "fixture_only",
      attempts: "fixture_only",
      evidence: "fixture_only",
      artifacts: "fixture_only",
      runners: "fixture_only",
      humanInput: "fixture_only",
    });
  });

  it("returns independent fixture values so callers cannot corrupt future loads", () => {
    const first = createWorkMapBudgetFixture();
    const second = createWorkMapBudgetFixture();

    first.workMap.nodes[0]!.id = "f".repeat(64);
    expect(second.workMap.nodes[0]!.id).not.toBe("f".repeat(64));
  });
});
