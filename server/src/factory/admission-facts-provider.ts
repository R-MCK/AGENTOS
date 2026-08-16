import type { AdmissionSnapshot, LinearIssueObservation } from "../domain/factory-records.js";

/**
 * Read-only boundary for freezing repository and policy evidence associated
 * with an observed Linear issue. Implementations must not claim work or
 * change any external system.
 */
export interface AdmissionFactsProvider {
  freeze(issue: LinearIssueObservation): Promise<AdmissionSnapshot>;
}
