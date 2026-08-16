import { describe, expect, it } from "vitest";
import { evaluateOverlap } from "../../src/domain/overlap-detector.js";
import { admissionSnapshot, implementationReservation } from "../support/factory-fixtures.js";
import { isoTimestamp, issueID } from "../../src/domain/ids.js";

describe("FileCopia semantic overlap detection", () => {
  it("holds a candidate whose dependency is actively reserved", () => {
    const result = evaluateOverlap(admissionSnapshot({ dependencies: [issueID("issue-2")] }), [implementationReservation()]);

    expect(result.overlaps).toBe(true);
    expect(result.findings).toContainEqual(expect.objectContaining({ name: "active_dependency" }));
  });

  it("holds a candidate whose active branch owner is reserved", () => {
    const result = evaluateOverlap(admissionSnapshot({ activeBranchOwner: "codex/FIL-2-policy" }), [implementationReservation()]);

    expect(result.overlaps).toBe(true);
    expect(result.findings).toContainEqual(expect.objectContaining({ name: "branch_owner" }));
  });

  it("normalizes paths and treats a reserved directory as conflicting with descendants", () => {
    const result = evaluateOverlap(admissionSnapshot({ predictedChangedFiles: ["./server//src/domain/admission-reviewer.ts"] }), [
      implementationReservation({ predictedChangedFiles: ["server/src/domain/"] }),
    ]);

    expect(result.overlaps).toBe(true);
    expect(result.findings).toContainEqual(expect.objectContaining({ name: "predicted_path_overlap" }));
  });

  it("does not treat matching paths in a different repository as an overlap", () => {
    const result = evaluateOverlap(admissionSnapshot({ predictedChangedFiles: ["server/src/domain/"] }), [
      implementationReservation({
        repository: "filecopia/other",
        predictedChangedFiles: ["server/src/domain/admission-reviewer.ts"],
      }),
    ]);

    expect(result.overlaps).toBe(false);
  });

  it("does not treat a branch owner in a different repository as an overlap", () => {
    const result = evaluateOverlap(admissionSnapshot({ activeBranchOwner: "codex/FIL-2-policy" }), [
      implementationReservation({ repository: "filecopia/other" }),
    ]);

    expect(result.overlaps).toBe(false);
  });

  it("ignores a released reservation", () => {
    const result = evaluateOverlap(admissionSnapshot(), [
      implementationReservation({ releasedAt: isoTimestamp("2026-08-16T10:00:00.000Z") }),
    ]);

    expect(result.overlaps).toBe(false);
  });
});
