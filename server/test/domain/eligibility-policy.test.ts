import { describe, expect, it } from "vitest";
import {
  compareEligibleCandidates,
  evaluateEligibility,
} from "../../src/domain/eligibility-policy.js";
import { isoTimestamp } from "../../src/domain/ids.js";
import { candidate, issue } from "../support/factory-fixtures.js";

describe("FileCopia eligibility policy", () => {
  it("requires exact triaged, no assignee, FileCopia, and non-terminal", () => {
    expect(evaluateEligibility(issue({ labels: ["triaged"], assigneeID: null })).eligible).toBe(true);
    expect(evaluateEligibility(issue({ labels: ["triage-complete"] })).eligible).toBe(false);
    expect(evaluateEligibility(issue({ assigneeID: "user-1" })).eligible).toBe(false);
    expect(evaluateEligibility(issue({ teamID: "other" })).eligible).toBe(false);
    expect(evaluateEligibility(issue({ projectID: "project-other" })).eligible).toBe(false);
    expect(evaluateEligibility(issue({ statusType: "completed" })).eligible).toBe(false);
  });

  it("does not treat similar labels or terminal states as eligible", () => {
    expect(evaluateEligibility(issue({ labels: ["Triaged"] })).eligible).toBe(false);
    expect(evaluateEligibility(issue({ statusType: "canceled" })).eligible).toBe(false);
    expect(evaluateEligibility(issue({ statusType: "cancelled" })).eligible).toBe(false);
  });

  it("enforces the configured team and project scope", () => {
    expect(evaluateEligibility(
      issue({ teamID: "team-configured", projectID: "project-configured" }),
      { teamID: "team-configured", projectID: "project-configured" },
    ).eligible).toBe(true);
  });

  it("orders priority, eligibility start, then identifier", () => {
    const candidates = [
      candidate({ identifier: "FIL-11", priority: 3 }),
      candidate({ identifier: "FIL-10", priority: 2, eligibilityStartedAt: isoTimestamp("2026-08-16T10:00:00.000Z") }),
      candidate({ identifier: "FIL-9", priority: 1, eligibilityStartedAt: isoTimestamp("2026-08-16T11:00:00.000Z") }),
    ];

    expect(candidates.sort(compareEligibleCandidates).map((x) => x.identifier)).toEqual([
      "FIL-9",
      "FIL-10",
      "FIL-11",
    ]);
  });

  it("places unprioritized candidates after prioritized candidates", () => {
    const candidates = [
      candidate({ identifier: "FIL-2", priority: null }),
      candidate({ identifier: "FIL-1", priority: 4 }),
    ];

    expect(candidates.sort(compareEligibleCandidates).map((x) => x.identifier)).toEqual([
      "FIL-1",
      "FIL-2",
    ]);
  });

  it("orders same-priority candidates by oldest eligibility start", () => {
    const candidates = [
      candidate({ identifier: "FIL-2", priority: 2, eligibilityStartedAt: isoTimestamp("2026-08-16T10:00:00.000Z") }),
      candidate({ identifier: "FIL-1", priority: 2, eligibilityStartedAt: isoTimestamp("2026-08-16T09:00:00.000Z") }),
    ];

    expect(candidates.sort(compareEligibleCandidates).map((x) => x.identifier)).toEqual([
      "FIL-1",
      "FIL-2",
    ]);
  });

  it("orders same-priority same-start candidates by identifier", () => {
    const candidates = [
      candidate({ identifier: "FIL-10", priority: 2 }),
      candidate({ identifier: "FIL-9", priority: 2 }),
    ];

    expect(candidates.sort(compareEligibleCandidates).map((x) => x.identifier)).toEqual([
      "FIL-10",
      "FIL-9",
    ]);
  });
});
