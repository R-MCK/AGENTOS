import { describe, expect, it } from "vitest";
import { episodeID, issueID } from "../../src/domain/ids.js";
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
});
