import { describe, expect, it } from "vitest";
import { buildShadowSchedule } from "../../src/domain/shadow-scheduler.js";
import {
  admissionSnapshotID,
  episodeID,
  isoTimestamp,
  issueID,
} from "../../src/domain/ids.js";
import type { AdmissionSnapshot } from "../../src/domain/factory-records.js";
import { admissionSnapshot, implementationReservation } from "../support/factory-fixtures.js";

function snapshot(number: number, overrides: Partial<AdmissionSnapshot> = {}) {
  return admissionSnapshot({
    id: admissionSnapshotID(`snapshot-${number}`),
    issueID: issueID(`issue-${number}`),
    episodeID: episodeID(number),
    frozenAt: isoTimestamp(`2026-08-16T09:0${number}:00.000Z`),
    sourceRevision: `revision-${number}`,
    sourceDigest: `source-digest-${number}`,
    predictedChangedFiles: [`server/src/domain/candidate-${number}.ts`],
    ...overrides,
  });
}

function reservation(
  number: number,
  runState?: "reviewing" | "queued" | "needs_attention" | "preparing" | "running",
) {
  return implementationReservation({
    issueID: issueID(`active-${number}`),
    episodeID: episodeID(number),
    branch: `codex/active-${number}`,
    worktree: `/worktrees/active-${number}`,
    predictedChangedFiles: [`server/src/domain/active-${number}.ts`],
    ...(runState === undefined ? {} : { runState }),
  });
}

describe("FileCopia shadow scheduling", () => {
  it("does not let reviewing or held candidates consume a scarce implementation slot", () => {
    const schedule = buildShadowSchedule({
      snapshots: [
        snapshot(1, { checks: [{ name: "ownership", outcome: "UNKNOWN" }] }),
        snapshot(2, { dependencies: [issueID("active-1")] }),
        snapshot(3),
      ],
      activeReservations: [reservation(1), reservation(2)],
      capacity: 3,
    });

    expect(schedule.decisions.map((decision) => [decision.issueID, decision.action, decision.hypotheticalSlot])).toEqual([
      [issueID("issue-1"), "needs_attention", null],
      [issueID("issue-2"), "hold", null],
      [issueID("issue-3"), "would_dispatch", 3],
    ]);
  });

  it("never returns more than three would-dispatch decisions", () => {
    const schedule = buildShadowSchedule({
      snapshots: [snapshot(1), snapshot(2), snapshot(3), snapshot(4), snapshot(5)],
      activeReservations: [],
      capacity: 3,
    });

    expect(schedule.decisions.filter((decision) => decision.action === "would_dispatch")).toHaveLength(3);
    expect(schedule.decisions.filter((decision) => decision.action === "hold")).toHaveLength(2);
  });

  it("holds later candidates that semantically overlap a provisional dispatch", () => {
    const schedule = buildShadowSchedule({
      snapshots: [
        snapshot(1, { predictedChangedFiles: ["server/src/domain/"] }),
        snapshot(2, { predictedChangedFiles: ["server/src/domain/admission-reviewer.ts"] }),
      ],
      activeReservations: [],
      capacity: 3,
    });

    expect(schedule.decisions.map((decision) => [decision.issueID, decision.action])).toEqual([
      [issueID("issue-1"), "would_dispatch"],
      [issueID("issue-2"), "hold"],
    ]);
  });

  it("holds only the dependent candidate while allowing its prerequisite to use a slot", () => {
    const schedule = buildShadowSchedule({
      snapshots: [
        snapshot(1, { dependencies: [issueID("issue-2")] }),
        snapshot(2),
      ],
      activeReservations: [],
      capacity: 3,
    });

    expect(schedule.decisions.map((decision) => [decision.issueID, decision.action])).toEqual([
      [issueID("issue-1"), "hold"],
      [issueID("issue-2"), "would_dispatch"],
    ]);
  });

  it("counts only preparing and running reservations against capacity", () => {
    const schedule = buildShadowSchedule({
      snapshots: [snapshot(1)],
      activeReservations: [
        reservation(1, "reviewing"),
        reservation(2, "queued"),
        reservation(3, "needs_attention"),
        reservation(4, "preparing"),
        reservation(5, "running"),
      ],
      capacity: 3,
    });

    expect(schedule.activeImplementationCount).toBe(2);
    expect(schedule.decisions[0]).toMatchObject({ action: "would_dispatch", hypotheticalSlot: 3 });
  });

  it("preserves the deterministic eligibility order supplied by the caller", () => {
    const schedule = buildShadowSchedule({
      snapshots: [
        snapshot(3, { frozenAt: isoTimestamp("2026-08-16T09:00:00.000Z") }),
        snapshot(2, { frozenAt: isoTimestamp("2026-08-16T09:00:00.000Z") }),
        snapshot(1, { frozenAt: isoTimestamp("2026-08-16T08:00:00.000Z") }),
      ],
      activeReservations: [],
      capacity: 3,
    });

    expect(schedule.decisions.map((decision) => decision.issueID)).toEqual([
      issueID("issue-3"),
      issueID("issue-2"),
      issueID("issue-1"),
    ]);
  });

  it("produces the same evidence digest for equivalent finding objects", () => {
    const first = buildShadowSchedule({
      snapshots: [snapshot(1, { checks: [{ name: "ownership", outcome: "PASS", summary: "confirmed" }] })],
      activeReservations: [],
      capacity: 3,
    });
    const second = buildShadowSchedule({
      snapshots: [snapshot(1, { checks: [{ outcome: "PASS", summary: "confirmed", name: "ownership" }] })],
      activeReservations: [],
      capacity: 3,
    });

    expect(first.decisions[0]?.evidenceDigest).toBe(second.decisions[0]?.evidenceDigest);
  });
});
