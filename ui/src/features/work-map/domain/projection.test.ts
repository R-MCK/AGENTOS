import { createWorkMapBudgetFixture } from "@/data/control-plane-fixtures";
import { parseControlPlaneSnapshot } from "@/domain/control-plane-v1";
import { describe, expect, it } from "vitest";
import { createWorkMapGraph } from "./graph";
import {
  completedTaskRootIDs,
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
    const runs = snapshot.workMap.nodes.filter(node => node.kind === "task_run");
    const [fresh, weekOld, monthOld, unknownTime] = runs;
    for (const [node, updatedAt] of [[fresh, "2026-08-17T01:00:00.000Z"], [weekOld, "2026-08-12T01:00:00.000Z"], [monthOld, "2026-07-25T01:00:00.000Z"], [unknownTime, null]] as const) {
      node!.label = "Time filter target"; node!.title = "Time filter target"; node!.updatedAt = updatedAt;
    }
    const within = (timeRange: WorkMapFilter["timeRange"]) => projectWorkMap(snapshot.workMap, { ...DEFAULT_WORK_MAP_FILTER, timeRange, query: "Time filter target" }, { requestedGroupID: null }, NOW, DEFAULT_RENDER_BUDGET).nodeIDs;
    expect(within("24h")).toContain(fresh!.id);
    expect(within("24h")).not.toContain(weekOld!.id);
    expect(within("7d")).toContain(weekOld!.id);
    expect(within("7d")).not.toContain(monthOld!.id);
    expect(within("30d")).toContain(monthOld!.id);
    expect(within("30d")).not.toContain(unknownTime!.id);
  });

  it("keeps agent, gate, runner, and task scope narrow before ownership ancestors are retained", () => {
    const snapshot = createWorkMapBudgetFixture();
    const attempt = snapshot.workMap.nodes.find(node => node.kind === "agent_attempt")!;
    const runID = attempt.details.runID;
    const gate = snapshot.workMap.nodes.find(node => node.kind === "gate" && node.details.runID === runID)!;
    const runner = snapshot.workMap.nodes.find(node => node.kind === "runner" && snapshot.workMap.edges.some(edge => edge.sourceID === attempt.id && edge.targetID === node.id))!;
    const idsFor = (filter: Partial<WorkMapFilter>) => projectWorkMap(snapshot.workMap, { ...DEFAULT_WORK_MAP_FILTER, timeRange: "all", ...filter }, { requestedGroupID: null }, NOW, DEFAULT_RENDER_BUDGET).nodeIDs;
    expect(idsFor({ agentID: attempt.id })).toContain(attempt.id);
    expect(idsFor({ agentID: attempt.id })).not.toContain(gate.id);
    expect(idsFor({ gateID: gate.id })).toContain(gate.id);
    expect(idsFor({ gateID: gate.id })).not.toContain(attempt.id);
    expect(idsFor({ runnerID: runner.id })).toContain(runner.id);
    expect(idsFor({ runnerID: runner.id })).not.toContain(gate.id);
    expect(idsFor({ taskID: runID, agentID: attempt.id })).toContain(attempt.id);
    expect(idsFor({ taskID: runID, agentID: attempt.id })).not.toContain(gate.id);
  });

  it("expands edge-only overflow through independently matched real endpoints", () => {
    const snapshot = createWorkMapBudgetFixture();
    const filter = { ...DEFAULT_WORK_MAP_FILTER, timeRange: "all" as const };
    const budget = { maxNodes: 251, maxEdges: 1 };
    const base = projectWorkMap(snapshot.workMap, filter, { requestedGroupID: null }, NOW, budget);
    const group = base.nodes.find(node => node.kind === "overflow_group")!;
    expect(base.expansionMembers.get(group.id)?.size).toBe(0);
    expect(base.expansionEdges.get(group.id)?.size).toBeGreaterThan(0);
    const expanded = projectWorkMap(snapshot.workMap, filter, { requestedGroupID: group.id }, NOW, budget);
    expect(expanded.edges.map(edge => edge.id)).not.toEqual(base.edges.map(edge => edge.id));
    expect(expanded.nodeIDs.has(group.id)).toBe(false);
    expect(expanded.edges.length).toBeLessThanOrEqual(budget.maxEdges);
    expect(expanded.edges.every(edge => expanded.nodeIDs.has(edge.sourceID) && expanded.nodeIDs.has(edge.targetID))).toBe(true);
  });

  it("gives stage safety semantics precedence over contradictory PASS outcomes", () => {
    const snapshot = createWorkMapBudgetFixture();
    const [attention, failed, active] = snapshot.workMap.nodes.filter(node => node.kind === "task_run");
    attention!.details.stage = "needs_attention"; attention!.details.outcome = "PASS";
    failed!.details.stage = "failed"; failed!.details.outcome = "PASS";
    active!.details.stage = "running"; active!.details.outcome = "PASS";
    const graph = createWorkMapGraph(snapshot.workMap);
    expect(graph.nodesByID.get(attention!.id)?.status).toBe("blocked");
    expect(graph.nodesByID.get(failed!.id)?.status).toBe("failed");
    expect(graph.nodesByID.get(active!.id)?.status).toBe("running");
  });

  it("does not let a cross-project edge turn foreign ownership into a project-filter match", () => {
    const raw = structuredClone(createWorkMapBudgetFixture()) as unknown as Record<string, unknown>;
    const projectID = "f".repeat(64);
    const projects = raw.projects as Array<Record<string, unknown>>;
    projects.push({ id: projectID, name: "Other", repository: "other/repo", defaultBranch: "main" });
    const map = raw.workMap as { nodes: Array<Record<string, unknown>> };
    const originalProject = map.nodes.find(node => node.kind === "project")!;
    map.nodes.push({ ...originalProject, id: projectID, projectID, parentID: null, details: { ...(originalProject.details as Record<string, unknown>), projectID, name: "Other", repository: "other/repo" } });
    const foreignTicket = map.nodes.find(node => node.kind === "shadow_ticket")!;
    foreignTicket.projectID = projectID; foreignTicket.parentID = projectID;
    const moved = new Set<string>([foreignTicket.id as string]);
    for (let changed = true; changed;) {
      changed = false;
      for (const node of map.nodes) if (moved.has(node.parentID as string) && node.projectID !== projectID) { node.projectID = projectID; moved.add(node.id as string); changed = true; }
    }
    const snapshot = parseControlPlaneSnapshot(raw);
    const original = projectWorkMap(snapshot.workMap, { ...DEFAULT_WORK_MAP_FILTER, timeRange: "all", projectID: originalProject.id as string }, { requestedGroupID: null }, NOW, DEFAULT_RENDER_BUDGET);
    expect(original.nodeIDs.has(foreignTicket.id as string)).toBe(false);
    const selected = projectWorkMap(snapshot.workMap, { ...DEFAULT_WORK_MAP_FILTER, timeRange: "all", projectID }, { requestedGroupID: null }, NOW, { maxNodes: 251, maxEdges: 1 });
    expect(selected.nodes.find(node => node.kind === "overflow_group")?.projectID).toBe(projectID);
  });

  it("finds completed roots through the full explicit ownership chain, not ID prefixes", () => {
    const snapshot = createWorkMapBudgetFixture();
    const tasks = snapshot.workMap.nodes.filter(node => node.kind === "task_run");
    const [outer, nested] = tasks;
    const intermediary = snapshot.workMap.nodes.find(node => node.kind === "gate" && node.details.runID === outer!.id)!;
    outer!.details.outcome = "PASS";
    nested!.details.outcome = "PASS";
    nested!.parentID = intermediary.id;
    const graph = createWorkMapGraph(snapshot.workMap);
    expect(completedTaskRootIDs(graph, new Set([outer!.id, intermediary.id, nested!.id]))).toEqual([outer!.id]);
  });

  it("projects a valid unique-ID 1000-node ownership chain with near-linear parent traversal", () => {
    const base = createWorkMapBudgetFixture().workMap;
    const project = base.nodes.find(node => node.kind === "project")!;
    const template = base.nodes.find(node => node.kind === "task_run")!;
    const id = (value: number) => value.toString(16).padStart(64, "0");
    const nodes = [project, ...Array.from({ length: 999 }, (_, index) => {
      const nodeID = id(10_000 + index);
      return { ...template, id: nodeID, projectID: project.id, parentID: index === 0 ? project.id : id(9_999 + index), label: "Chain task", title: "Chain task", details: { ...template.details, runID: nodeID, stage: "observed", outcome: "UNKNOWN" } };
    })] as unknown as typeof base.nodes;
    const diagnostics = { parentLinkVisits: 0 };
    const projection = projectWorkMap({ nodes, edges: [] }, { ...DEFAULT_WORK_MAP_FILTER, timeRange: "all", query: "Chain task" }, { requestedGroupID: null }, NOW, DEFAULT_RENDER_BUDGET, diagnostics);
    expect(projection.nodes.length).toBeLessThanOrEqual(250);
    expect(diagnostics.parentLinkVisits).toBeLessThanOrEqual(1_500);
  });
});
