import { describe, expect, it } from "vitest";
import { episodeID, isoTimestamp, issueID } from "../../src/domain/ids.js";
import { admissionKey, transitionRun } from "../../src/domain/factory-lifecycle.js";

describe("factory run lifecycle", () => {
  it("builds a stable episode-scoped admission key", () => {
    expect(admissionKey(issueID("lin-1"), episodeID(2))).toBe("linear:lin-1:2");
  });

  it("rejects publication from reviewing", () => {
    expect(() => transitionRun("reviewing", "publishing_pr")).toThrow(/illegal/);
  });

  it("allows a blocked run to return to reviewing after relevant change", () => {
    expect(transitionRun("needs_attention", "reviewing")).toBe("reviewing");
  });

  it("keeps the human-only ready state terminal", () => {
    expect(() => transitionRun("ready_for_human", "reviewing")).toThrow(/illegal/);
  });

  it("accepts canonical ISO timestamps and rejects parseable non-ISO strings", () => {
    expect(isoTimestamp("2026-08-16T09:00:00.000Z")).toBe("2026-08-16T09:00:00.000Z");
    expect(() => isoTimestamp("August 16, 2026 09:00:00 UTC")).toThrow(/ISO/);
  });
});
