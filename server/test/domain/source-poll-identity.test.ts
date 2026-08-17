import { describe, expect, it } from "vitest";
import { isoTimestamp, shadowEvaluationID } from "../../src/domain/ids.js";
import { canonicalSourcePollID, type SourcePollIdentityInput } from "../../src/domain/source-poll-identity.js";

describe("factory source-poll identity", () => {
  it("is stable for a structurally identical source poll", () => {
    const input: SourcePollIdentityInput = {
      scope: "filecopia",
      observedAt: isoTimestamp("2026-08-16T09:00:00.000Z"),
      complete: false,
      observedIssueCount: 1,
      observationSetDigest: "a".repeat(64),
      evaluationID: null,
    };

    expect(canonicalSourcePollID(input)).toBe(canonicalSourcePollID(structuredClone(input)));
  });

  it("separates complete polls linked to different evaluations", () => {
    const input: SourcePollIdentityInput = {
      scope: "filecopia",
      observedAt: isoTimestamp("2026-08-16T09:00:00.000Z"),
      complete: true,
      observedIssueCount: 1,
      observationSetDigest: "a".repeat(64),
      evaluationID: shadowEvaluationID("evaluation-one"),
    };

    expect(canonicalSourcePollID(input)).not.toBe(canonicalSourcePollID({
      ...input,
      evaluationID: shadowEvaluationID("evaluation-two"),
    }));
  });
});
