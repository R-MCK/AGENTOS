import { describe, expect, it } from "vitest";
import {
  canonicalAdmissionSnapshotID,
  canonicalShadowEvaluationID,
  canonicalShadowDecisionID,
} from "../../src/domain/shadow-evaluation-identity.js";
import { admissionSnapshot } from "../support/factory-fixtures.js";
import { admissionSnapshotID, isoTimestamp } from "../../src/domain/ids.js";
import { implementationReservation } from "../support/factory-fixtures.js";

describe("canonical shadow evaluation identity", () => {
  it("includes frozen scheduling facts but excludes provider IDs and volatile timestamps", () => {
    const original = admissionSnapshot({ id: "provider-one" as never, frozenAt: isoTimestamp("2026-08-16T09:00:00.000Z") });
    const replay = { ...original, id: "provider-two" as never, frozenAt: isoTimestamp("2026-08-16T10:00:00.000Z") };

    expect(canonicalAdmissionSnapshotID(original)).toBe(canonicalAdmissionSnapshotID(replay));
    expect(canonicalAdmissionSnapshotID({ ...original, baseSHA: "different-base" })).not.toBe(canonicalAdmissionSnapshotID(original));
    expect(canonicalAdmissionSnapshotID({ ...original, repository: "filecopia/other" })).not.toBe(canonicalAdmissionSnapshotID(original));
    expect(canonicalAdmissionSnapshotID({ ...original, sourceDigest: "different-source" })).not.toBe(canonicalAdmissionSnapshotID(original));
    expect(canonicalAdmissionSnapshotID({ ...original, policyDigest: "different-policy" })).not.toBe(canonicalAdmissionSnapshotID(original));
    expect(canonicalAdmissionSnapshotID({ ...original, checks: [{ name: "policy", outcome: "UNKNOWN" }] })).not.toBe(canonicalAdmissionSnapshotID(original));
    expect(canonicalAdmissionSnapshotID({ ...original, requiredEvidence: ["security"] })).not.toBe(canonicalAdmissionSnapshotID(original));
    expect(canonicalAdmissionSnapshotID({ ...original, predictedChangedFiles: ["server/src/http/app.ts"] })).not.toBe(canonicalAdmissionSnapshotID(original));
  });

  it("changes decision identity for competition or capacity while replay stays stable", () => {
    const first = canonicalShadowEvaluationID({ capacity: 1, admissionSnapshotIDs: ["snapshot-a", "snapshot-b"], activeReservations: [] });
    const replay = canonicalShadowEvaluationID({ capacity: 1, admissionSnapshotIDs: ["snapshot-a", "snapshot-b"], activeReservations: [] });
    const changedCapacity = canonicalShadowEvaluationID({ capacity: 2, admissionSnapshotIDs: ["snapshot-a", "snapshot-b"], activeReservations: [] });
    const changedCompetition = canonicalShadowEvaluationID({ capacity: 1, admissionSnapshotIDs: ["snapshot-a", "snapshot-c"], activeReservations: [] });

    expect(replay).toBe(first);
    expect(changedCapacity).not.toBe(first);
    expect(changedCompetition).not.toBe(first);
    expect(canonicalShadowDecisionID(first, admissionSnapshotID("snapshot-a"))).toBe(canonicalShadowDecisionID(replay, admissionSnapshotID("snapshot-a")));
    expect(canonicalShadowDecisionID(changedCapacity, admissionSnapshotID("snapshot-a"))).not.toBe(canonicalShadowDecisionID(first, admissionSnapshotID("snapshot-a")));
  });

  it("canonicalizes active reservations as a set", () => {
    const first = implementationReservation({ id: "reservation-a" as never, branch: "codex/FIL-1" });
    const second = implementationReservation({ id: "reservation-b" as never, branch: "codex/FIL-2" });

    expect(canonicalShadowEvaluationID({ capacity: 2, admissionSnapshotIDs: ["snapshot-a"], activeReservations: [first, second] }))
      .toBe(canonicalShadowEvaluationID({ capacity: 2, admissionSnapshotIDs: ["snapshot-a"], activeReservations: [second, first] }));
  });
});
