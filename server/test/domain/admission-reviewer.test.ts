import { describe, expect, it } from "vitest";
import { evaluateAdmission } from "../../src/domain/admission-reviewer.js";
import { admissionSnapshot } from "../support/factory-fixtures.js";

describe("FileCopia admission review", () => {
  it("never treats UNKNOWN as pass", () => {
    const result = evaluateAdmission(admissionSnapshot({ checks: [{ name: "ownership", outcome: "UNKNOWN" }] }));

    expect(result.outcome).toBe("UNKNOWN");
    expect(result.dispatchable).toBe(false);
  });

  it("fails closed when an admission check fails", () => {
    const result = evaluateAdmission(admissionSnapshot({ checks: [{ name: "policy", outcome: "FAIL" }] }));

    expect(result.outcome).toBe("FAIL");
    expect(result.dispatchable).toBe(false);
  });

  it("holds when required evidence is not present in the frozen checks", () => {
    const result = evaluateAdmission(admissionSnapshot({ requiredEvidence: ["security-review"] }));

    expect(result.outcome).toBe("UNKNOWN");
    expect(result.dispatchable).toBe(false);
    expect(result.findings).toContainEqual(expect.objectContaining({
      name: "security-review",
      outcome: "UNKNOWN",
    }));
  });

  it("freezes source and policy digests in its result", () => {
    const result = evaluateAdmission(admissionSnapshot());

    expect(result.sourceDigest).toBe("source-digest-1");
    expect(result.policyDigest).toBe("policy-digest-1");
    expect(result.evidenceDigest).toMatch(/^[a-f0-9]{64}$/);
  });
});
