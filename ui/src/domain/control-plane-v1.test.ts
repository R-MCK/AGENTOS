import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseControlPlaneEventPage,
  parseControlPlaneSnapshot,
} from "./control-plane-v1";
import { createWorkMapBudgetFixture } from "@/data/control-plane-fixtures";

const golden = JSON.parse(readFileSync(
  resolve(process.cwd(), "../server/test/fixtures/control-plane-v1.shadow.json"),
  "utf8",
)) as Record<string, unknown>;

function cloneGolden(): Record<string, unknown> {
  return structuredClone(golden);
}

describe("control-plane V1 client contract", () => {
  it("accepts the shared server golden snapshot", () => {
    const snapshot = parseControlPlaneSnapshot(golden);
    expect(snapshot.schema).toBe("agentos.control-plane");
    expect(snapshot.projects[0]?.defaultBranch).toBeNull();
  });

  it("fails closed for incompatible snapshots", () => {
    expect(() => parseControlPlaneSnapshot({ ...cloneGolden(), version: 2 })).toThrow();
    expect(() => parseControlPlaneSnapshot({ ...cloneGolden(), secret: "leak" })).toThrow();
  });

  it("rejects dangling graph edges, duplicate IDs, and unavailable operational nodes", () => {
    const dangling = cloneGolden();
    const workMap = dangling.workMap as { edges: Array<Record<string, unknown>> };
    workMap.edges[0] = { ...workMap.edges[0], targetID: "f".repeat(64) };
    expect(() => parseControlPlaneSnapshot(dangling)).toThrow();

    const duplicate = cloneGolden();
    const duplicateMap = duplicate.workMap as { nodes: Array<Record<string, unknown>> };
    duplicateMap.nodes.push(structuredClone(duplicateMap.nodes[0]));
    expect(() => parseControlPlaneSnapshot(duplicate)).toThrow();

    const operational = cloneGolden();
    const operationalMap = operational.workMap as { nodes: Array<Record<string, unknown>> };
    operationalMap.nodes.push({
      id: "e".repeat(64),
      kind: "task_run",
      details: {
        runID: "e".repeat(64),
        stage: "running",
        outcome: "UNKNOWN",
      },
    });
    expect(() => parseControlPlaneSnapshot(operational)).toThrow();
  });

  it("requires explicit, acyclic in-project ownership and permits nullable node times", () => {
    const nullable = cloneGolden();
    const nodes = (nullable.workMap as { nodes: Array<Record<string, unknown>> }).nodes;
    nodes[0] = { ...nodes[0], updatedAt: null };
    expect(parseControlPlaneSnapshot(nullable).workMap.nodes[0]?.updatedAt).toBeNull();

    const missingProject = cloneGolden();
    const missingNodes = (missingProject.workMap as { nodes: Array<Record<string, unknown>> }).nodes;
    missingNodes[1] = { ...missingNodes[1], projectID: "f".repeat(64) };
    expect(() => parseControlPlaneSnapshot(missingProject)).toThrow();

    const cycle = cloneGolden();
    const cycleNodes = (cycle.workMap as { nodes: Array<Record<string, unknown>> }).nodes;
    cycleNodes[0] = { ...cycleNodes[0], parentID: cycleNodes[1]!.id };
    cycleNodes[1] = { ...cycleNodes[1], parentID: cycleNodes[0]!.id };
    expect(() => parseControlPlaneSnapshot(cycle)).toThrow();
  });

  it("keeps ownership isolated when an allowed relationship crosses projects", () => {
    const crossProject = cloneGolden();
    const projectID = "d".repeat(64);
    const projects = crossProject.projects as Array<Record<string, unknown>>;
    projects.push({ id: projectID, name: "Other", repository: "other/repo", defaultBranch: null });
    const nodes = (crossProject.workMap as { nodes: Array<Record<string, unknown>> }).nodes;
    const firstProject = nodes[0]!;
    nodes.push({ ...firstProject, id: projectID, projectID, parentID: null, details: { ...(firstProject.details as Record<string, unknown>), projectID, name: "Other", repository: "other/repo" } });
    nodes[1] = { ...nodes[1], projectID, parentID: projectID };
    expect(parseControlPlaneSnapshot(crossProject).workMap.edges[0]?.sourceID).toBe(firstProject.id);
  });

  it("rejects cross-project ownership, disallowed parent kinds, and unrelated run ancestry", () => {
    const budget = () => structuredClone(createWorkMapBudgetFixture()) as unknown as Record<string, unknown>;
    const node = (snapshot: Record<string, unknown>, kind: string, index = 0) => {
      const nodes = ((snapshot.workMap as { nodes: Array<Record<string, unknown>> }).nodes);
      return nodes.filter(candidate => candidate.kind === kind)[index]!;
    };
    const setParent = (kind: string, parentKind: string) => {
      const snapshot = budget();
      const child = node(snapshot, kind);
      child.parentID = node(snapshot, parentKind).id;
      expect(() => parseControlPlaneSnapshot(snapshot)).toThrow();
    };

    const crossProject = budget();
    const projects = crossProject.projects as Array<Record<string, unknown>>;
    const otherProjectID = "f".repeat(64);
    projects.push({ id: otherProjectID, name: "Other", repository: "other/repo", defaultBranch: null });
    const nodes = (crossProject.workMap as { nodes: Array<Record<string, unknown>> }).nodes;
    const project = node(crossProject, "project");
    nodes.push({ ...project, id: otherProjectID, projectID: otherProjectID, parentID: null, details: { ...(project.details as Record<string, unknown>), projectID: otherProjectID, name: "Other", repository: "other/repo" } });
    node(crossProject, "shadow_ticket").parentID = otherProjectID;
    expect(() => parseControlPlaneSnapshot(crossProject)).toThrow();

    setParent("shadow_ticket", "task_run");
    setParent("task_run", "shadow_ticket");
    setParent("agent_attempt", "gate");
    setParent("gate", "artifact");
    setParent("artifact", "gate");
    setParent("human_input", "artifact");
    setParent("runner", "task_run");

    for (const kind of ["task_run", "agent_attempt", "gate", "artifact", "human_input"]) {
      const unrelatedRun = budget();
      const current = node(unrelatedRun, kind);
      const secondRun = node(unrelatedRun, "task_run", 1);
      current.details = { ...(current.details as Record<string, unknown>), runID: secondRun.id };
      expect(() => parseControlPlaneSnapshot(unrelatedRun)).toThrow();
    }
  });

  it("accepts the complete explicit ownership matrix when run ancestry matches", () => {
    const snapshot = structuredClone(createWorkMapBudgetFixture()) as unknown as Record<string, unknown>;
    const nodes = (snapshot.workMap as { nodes: Array<Record<string, unknown>> }).nodes;
    const byKind = (kind: string, index = 0) => nodes.filter(node => node.kind === kind)[index]!;
    const run = byKind("task_run");
    const attempt = byKind("agent_attempt");
    const nestedAttempt = byKind("agent_attempt", 1);
    nestedAttempt.parentID = attempt.id;
    nestedAttempt.details = { ...(nestedAttempt.details as Record<string, unknown>), runID: run.id };
    for (const kind of ["gate", "artifact", "human_input"]) {
      const child = byKind(kind);
      child.parentID = attempt.id;
      child.details = { ...(child.details as Record<string, unknown>), runID: run.id };
    }

    expect(parseControlPlaneSnapshot(snapshot).workMap.nodes).toHaveLength(250);
  });

  it("rejects invalid scalar values, unknown discriminants, and oversized source graphs", () => {
    expect(() => parseControlPlaneSnapshot({
      ...cloneGolden(),
      freshness: { ...(golden.freshness as Record<string, unknown>), generatedAt: "yesterday" },
    })).toThrow();
    expect(() => parseControlPlaneSnapshot({
      ...cloneGolden(),
      cursor: { ...(golden.cursor as Record<string, unknown>), sequence: Number.MAX_SAFE_INTEGER + 1 },
    })).toThrow();
    expect(() => parseControlPlaneSnapshot({
      ...cloneGolden(),
      cursor: { ...(golden.cursor as Record<string, unknown>), snapshotID: "not-a-digest" },
    })).toThrow();

    const unknownKind = cloneGolden();
    const unknownKindMap = unknownKind.workMap as { nodes: Array<Record<string, unknown>> };
    unknownKindMap.nodes[0] = { ...unknownKindMap.nodes[0], kind: "unbounded_future_kind" };
    expect(() => parseControlPlaneSnapshot(unknownKind)).toThrow();

    const oversized = structuredClone(createWorkMapBudgetFixture()) as unknown as Record<string, unknown>;
    const oversizedMap = oversized.workMap as { nodes: Array<Record<string, unknown>> };
    oversizedMap.nodes.push(...Array.from({ length: 751 }, (_, index) => {
      const id = (1_000_000 + index).toString(16).padStart(64, "0");
      return { id, kind: "runner", details: { runnerID: id, name: "synthetic runner", health: "online" } };
    }));
    expect(() => parseControlPlaneSnapshot(oversized)).toThrow();
  });

  it("validates closed, contiguous invalidation pages", () => {
    const page = {
      schema: "agentos.control-plane.events",
      version: 1,
      events: [{ sequence: 2, occurredAt: "2026-08-17T10:00:00.000Z", kind: "projection_invalidated" }],
      after: 1,
      nextAfter: 2,
      hasMore: false,
      gapDetected: false,
      reconnectRequired: false,
    };
    expect(parseControlPlaneEventPage(page).nextAfter).toBe(2);
    expect(() => parseControlPlaneEventPage({ ...page, events: [{ ...page.events[0], kind: "mutation" }] })).toThrow();
    expect(() => parseControlPlaneEventPage({ ...page, nextAfter: 3 })).toThrow();
  });
});
