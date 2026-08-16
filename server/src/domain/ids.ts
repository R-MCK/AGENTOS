/** A nominal type prevents identifiers from one external system being mixed with another. */
declare const idBrand: unique symbol;
declare const timestampBrand: unique symbol;

type BrandedID<Kind extends string, Value extends string | number> = Value & {
  readonly [idBrand]: Kind;
};

export type LinearIssueID = BrandedID<"LinearIssueID", string>;
export type EligibilityEpisodeID = BrandedID<"EligibilityEpisodeID", number>;
export type FactoryRunID = BrandedID<"FactoryRunID", string>;
export type AttemptID = BrandedID<"AttemptID", string>;
export type AdmissionSnapshotID = BrandedID<"AdmissionSnapshotID", string>;
export type AdmissionFindingID = BrandedID<"AdmissionFindingID", string>;
export type ShadowDecisionID = BrandedID<"ShadowDecisionID", string>;
export type ShadowEvaluationID = BrandedID<"ShadowEvaluationID", string>;
export type ImplementationReservationID = BrandedID<"ImplementationReservationID", string>;
export type ControlPlaneEventID = BrandedID<"ControlPlaneEventID", string>;

export type ISOTimestamp = string & {
  readonly [timestampBrand]: "ISOTimestamp";
};

function externalStringID<Kind extends string>(value: string): BrandedID<Kind, string> {
  if (value.trim().length === 0) {
    throw new Error("external identifier must not be empty");
  }

  return value as BrandedID<Kind, string>;
}

export function issueID(value: string): LinearIssueID {
  return externalStringID<"LinearIssueID">(value);
}

export function runID(value: string): FactoryRunID {
  return externalStringID<"FactoryRunID">(value);
}

export function attemptID(value: string): AttemptID {
  return externalStringID<"AttemptID">(value);
}

export function admissionSnapshotID(value: string): AdmissionSnapshotID {
  return externalStringID<"AdmissionSnapshotID">(value);
}

export function admissionFindingID(value: string): AdmissionFindingID {
  return externalStringID<"AdmissionFindingID">(value);
}

export function shadowDecisionID(value: string): ShadowDecisionID {
  return externalStringID<"ShadowDecisionID">(value);
}

export function shadowEvaluationID(value: string): ShadowEvaluationID {
  return externalStringID<"ShadowEvaluationID">(value);
}

export function implementationReservationID(value: string): ImplementationReservationID {
  return externalStringID<"ImplementationReservationID">(value);
}

export function controlPlaneEventID(value: string): ControlPlaneEventID {
  return externalStringID<"ControlPlaneEventID">(value);
}

export function episodeID(value: number): EligibilityEpisodeID {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error("eligibility episode ID must be a positive safe integer");
  }

  return value as EligibilityEpisodeID;
}

export function isoTimestamp(value: string): ISOTimestamp {
  const parsed = new Date(value);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString() !== value
  ) {
    throw new Error("timestamp must be a valid ISO timestamp");
  }

  return value as ISOTimestamp;
}
