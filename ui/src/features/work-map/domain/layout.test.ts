import { describe, expect, it } from "vitest";
import type { GraphNode } from "./graph";
import { canonicalWorkMapLayout } from "./layout";

const node = (id: string, kind: GraphNode["kind"], parentID: string | null, projectID = "project-a"): GraphNode => ({
  id, kind, parentID, projectID, title: id, label: id, status: "running", updatedAt: null, runID: kind === "task_run" ? id : null,
});

describe("canonicalWorkMapLayout", () => {
  it("places projects on a stable ring and pins take precedence", () => {
    const nodes = [node("project-b", "project", null, "project-b"), node("project-a", "project", null), node("task-a", "task_run", "project-a")];

    const first = canonicalWorkMapLayout(nodes, { kind: "constellation" }, {});
    const second = canonicalWorkMapLayout(nodes, { kind: "constellation" }, {});
    const pinned = canonicalWorkMapLayout(nodes, { kind: "constellation" }, { "project-a": { x: 420, y: 180 } });

    expect(first).toEqual(second);
    expect(first.positions["project-a"]).toEqual({ x: 360, y: 0 });
    expect(first.positions["project-b"]).toEqual({ x: 360 * Math.cos(Math.PI / 4), y: 360 * Math.sin(Math.PI / 4) });
    expect(pinned.positions["project-a"]).toEqual({ x: 420, y: 180 });
    expect(pinned.pinnedNodeIDs).toEqual(new Set(["project-a"]));
  });

  it("keeps an explicit pin even when it collides with an unpinned lane node", () => {
    const nodes = [node("project-a", "project", null), node("task-a", "task_run", "project-a"), node("gate-a", "gate", "task-a")];
    const layout = canonicalWorkMapLayout(nodes, { kind: "project", projectNodeID: "project-a" }, { "task-a": { x: 280, y: 0 } });

    expect(layout.positions["task-a"]).toEqual(layout.positions["gate-a"]);
    expect(layout.pinnedNodeIDs).toEqual(new Set(["task-a"]));
  });

  it("keeps a focused project in deterministic non-overlapping lanes", () => {
    const nodes = [
      node("project-a", "project", null),
      node("task-a", "task_run", "project-a"),
      node("attempt-a", "agent_attempt", "task-a"),
      node("attempt-b", "agent_attempt", "attempt-a"),
      node("gate-a", "gate", "task-a"),
      node("artifact-a", "artifact", "task-a"),
      node("input-a", "human_input", "task-a"),
      node("task-b", "task_run", "project-a"),
      node("gate-b", "gate", "task-b"),
      node("project-b", "project", null, "project-b"),
      node("foreign-task", "task_run", "project-b", "project-b"),
    ];

    const layout = canonicalWorkMapLayout(nodes, { kind: "project", projectNodeID: "project-a" }, {});
    const firstLane = ["task-a", "attempt-a", "attempt-b", "gate-a", "artifact-a", "input-a"].map(id => layout.positions[id]!.y);
    const secondLane = ["task-b", "gate-b"].map(id => layout.positions[id]!.y);

    expect(layout.positions["task-a"]?.x).toBe(-420);
    expect(layout.positions["attempt-a"]?.x).toBe(0);
    expect(layout.positions["attempt-b"]?.x).toBe(56);
    expect(layout.positions["gate-a"]?.x).toBe(280);
    expect(layout.positions["artifact-a"]?.x).toBe(520);
    expect(layout.positions["input-a"]?.x).toBe(520);
    expect(Math.max(...firstLane)).toBeLessThan(Math.min(...secondLane));
    expect(layout.positions["foreign-task"]).toBeUndefined();
  });
});
