import { createHash } from "node:crypto";
import type { AdmissionFinding, AdmissionSnapshot, EvidenceOutcome } from "./factory-records.js";

export type AdmissionReviewResult = Readonly<{
  outcome: EvidenceOutcome;
  dispatchable: boolean;
  sourceDigest: string;
  policyDigest: string;
  evidenceDigest: string;
  findings: readonly AdmissionFinding[];
}>;

/**
 * Reviews only frozen evidence. Missing or UNKNOWN required evidence is never
 * promoted to PASS, so a later adapter must provide a new snapshot to retry.
 */
export function evaluateAdmission(snapshot: AdmissionSnapshot): AdmissionReviewResult {
  const findings = [...snapshot.checks, ...missingRequiredEvidence(snapshot)];
  const outcome = admissionOutcome(findings);

  return {
    outcome,
    dispatchable: outcome === "PASS",
    sourceDigest: snapshot.sourceDigest,
    policyDigest: snapshot.policyDigest,
    evidenceDigest: canonicalEvidenceDigest({
      sourceDigest: snapshot.sourceDigest,
      policyDigest: snapshot.policyDigest,
      findings,
    }),
    findings,
  };
}

function missingRequiredEvidence(snapshot: AdmissionSnapshot): readonly AdmissionFinding[] {
  const available = new Set(snapshot.checks.map((check) => check.name));
  return (snapshot.requiredEvidence ?? [])
    .filter((name) => !available.has(name))
    .sort()
    .map((name) => ({
      name,
      outcome: "UNKNOWN" as const,
      code: "required_evidence_missing",
      severity: "error" as const,
      summary: "Required evidence was absent from the frozen admission snapshot.",
    }));
}

function admissionOutcome(findings: readonly AdmissionFinding[]): EvidenceOutcome {
  if (findings.length === 0) return "UNKNOWN";
  if (findings.some((finding) => finding.outcome === "FAIL")) return "FAIL";
  if (findings.some((finding) => finding.outcome === "UNKNOWN")) return "UNKNOWN";
  return "PASS";
}

export function canonicalEvidenceDigest(value: unknown): string {
  return createHash("sha256").update(canonicalJSON(value)).digest("hex");
}

function canonicalJSON(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(",")}]`;

  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJSON(record[key])}`)
    .join(",")}}`;
}
