import { createWorkMapBudgetFixture } from "@/data/control-plane-fixtures";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RENDER_BUDGET,
  DEFAULT_WORK_MAP_FILTER,
  projectWorkMap,
  type WorkMapFilter,
} from "./projection";

const NOW = new Date("2026-08-17T12:00:00.000Z");

describe("projectWorkMap", () => {
  it("produces the exact deterministic acceptance budget without orphan edges", () => {
    const snapshot = createWorkMapBudgetFixture();

    const result = projectWorkMap(
      snapshot.workMap,
      { ...DEFAULT_WORK_MAP_FILTER, timeRange: "all" },
      { requestedGroupID: null },
      NOW,
      DEFAULT_RENDER_BUDGET,
    );

    expect(result.nodes).toHaveLength(250);
    expect(result.edges).toHaveLength(500);
    expect(result.edges.every(edge => result.nodeIDs.has(edge.sourceID) && result.nodeIDs.has(edge.targetID))).toBe(true);
    expect(result.nodes.map(node => node.id)).toEqual([...result.nodes.map(node => node.id)].sort());
    expect(result.edges.map(edge => edge.id)).toEqual([...result.edges.map(edge => edge.id)].sort());
  });

  it("keeps ownership ancestors while applying intersecting status, kind, query, and entity filters", () => {
    const snapshot = createWorkMapBudgetFixture();
    const run = snapshot.workMap.nodes.find(node => node.kind === "task_run")!;
    const ticket = snapshot.workMap.nodes.find(node => node.kind === "shadow_ticket")!;
    const project = snapshot.workMap.nodes.find(node => node.kind === "project")!;
    const filter: WorkMapFilter = {
      ...DEFAULT_WORK_MAP_FILTER,
      timeRange: "all",
      query: run.label!,
      statuses: new Set(["unknown"]),
      kinds: new Set(["task_run"]),
      projectID: project.id,
      taskID: run.id,
    };

    const result = projectWorkMap(snapshot.workMap, filter, { requestedGroupID: null }, NOW, DEFAULT_RENDER_BUDGET);

    expect(result.nodeIDs).toEqual(new Set([project.id, ticket.id, run.id]));
    expect(result.edges.every(edge => result.nodeIDs.has(edge.sourceID) && result.nodeIDs.has(edge.targetID))).toBe(true);
  });

  it("keeps live work distinct from completed history and never exceeds supplied hard limits", () => {
    const snapshot = createWorkMapBudgetFixture();
    const result = projectWorkMap(
      snapshot.workMap,
      { ...DEFAULT_WORK_MAP_FILTER, timeRange: "live" },
      { requestedGroupID: null },
      NOW,
      { maxNodes: 7, maxEdges: 8 },
    );

    expect(result.nodes).toHaveLength(7);
    expect(result.edges.length).toBeLessThanOrEqual(8);
    expect(result.nodes.some(node => node.kind === "overflow_group")).toBe(true);
    expect(result.expansionMembers.size).toBeGreaterThan(0);
  });

  it("collapses completed operational subgraphs into a stable history group with provenance", () => {
    const source = createWorkMapBudgetFixture();
    const selected = [source.workMap.nodes[0]!, source.workMap.nodes[1]!, ...source.workMap.nodes.slice(10, 22)];
    const selectedIDs = new Set(selected.map(node => node.id));
    const snapshot = {
      nodes: selected,
      edges: source.workMap.edges.filter(edge => selectedIDs.has(edge.sourceID) && selectedIDs.has(edge.targetID)),
    };
    for (const node of snapshot.nodes) {
      if (node.kind === "task_run" || node.kind === "agent_attempt") node.details.outcome = "PASS";
      if (node.kind === "gate" || node.kind === "artifact") node.details.outcome = "PASS";
      if (node.kind === "human_input") { node.details.status = "resolved"; node.details.outcome = "PASS"; }
    }

    const result = projectWorkMap(
      snapshot,
      { ...DEFAULT_WORK_MAP_FILTER, timeRange: "all" },
      { requestedGroupID: null },
      NOW,
      { maxNodes: 9, maxEdges: 50 },
    );
    const group = result.nodes.find(node => node.kind === "history_group");

    expect(group).toBeDefined();
    expect(result.expansionMembers.get(group!.id)?.size).toBeGreaterThan(0);
    expect(result.expansionEdges.get(group!.id)?.size).toBeGreaterThan(0);
    expect(result.nodes.length).toBeLessThanOrEqual(9);
    expect(result.edges.length).toBeLessThanOrEqual(50);
  });

  it("expands overflow provenance only within the same hard node and edge budgets", () => {
    const snapshot = createWorkMapBudgetFixture();
    const budget = { maxNodes: 7, maxEdges: 8 };
    const base = projectWorkMap(snapshot.workMap, DEFAULT_WORK_MAP_FILTER, { requestedGroupID: null }, NOW, budget);
    const overflow = base.nodes.find(node => node.kind === "overflow_group")!;
    const expanded = projectWorkMap(snapshot.workMap, DEFAULT_WORK_MAP_FILTER, {
      requestedGroupID: overflow.id,
    }, NOW, budget);

    expect(expanded.nodes.length).toBeLessThanOrEqual(budget.maxNodes);
    expect(expanded.edges.length).toBeLessThanOrEqual(budget.maxEdges);
    expect(expanded.edges.every(edge => expanded.nodeIDs.has(edge.sourceID) && expanded.nodeIDs.has(edge.targetID))).toBe(true);
    expect(expanded.nodes.some(node => node.kind !== "overflow_group" && !base.nodeIDs.has(node.id))).toBe(true);
    expect(expanded.nodes.some(node => node.id === overflow.id)).toBe(false);
  });

  it("uses real nullable timestamps for finite ranges and never searches opaque identifiers", () => {
    const snapshot = createWorkMapBudgetFixture();
    const run = snapshot.workMap.nodes.find(node => node.kind === "task_run")!;
    run.updatedAt = null;
    const stale = projectWorkMap(snapshot.workMap, { ...DEFAULT_WORK_MAP_FILTER, timeRange: "24h", query: run.id }, { requestedGroupID: null }, NOW, DEFAULT_RENDER_BUDGET);
    expect(stale.nodeIDs.has(run.id)).toBe(false);
    const all = projectWorkMap(snapshot.workMap, { ...DEFAULT_WORK_MAP_FILTER, timeRange: "all", query: run.id }, { requestedGroupID: null }, NOW, DEFAULT_RENDER_BUDGET);
    expect(all.nodeIDs.has(run.id)).toBe(false);
  });
});
