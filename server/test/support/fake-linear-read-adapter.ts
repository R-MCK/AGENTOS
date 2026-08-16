import type { LinearIssueObservation } from "../../src/domain/factory-records.js";
import type { LinearIssueID } from "../../src/domain/ids.js";
import {
  type LinearCandidateRequest,
  type LinearPollResult,
  type LinearReadAdapterContract,
} from "../../src/adapters/linear-read-adapter.js";

/** Deterministic read-only source fake for shadow-factory contract tests. */
export class FakeLinearReadAdapter implements LinearReadAdapterContract {
  readonly readCalls: LinearIssueID[] = [];
  readonly candidateRequests: LinearCandidateRequest[] = [];
  nextResult?: LinearPollResult;

  constructor(
    readonly issues: readonly LinearIssueObservation[] = [],
    nextResult?: LinearPollResult,
  ) {
    this.nextResult = nextResult;
  }

  async listCandidates(request: LinearCandidateRequest): Promise<LinearPollResult> {
    this.candidateRequests.push({ ...request });
    if (this.nextResult !== undefined) return this.nextResult;
    return { issues: this.issues, complete: true, nextCursor: null };
  }

  async readIssue(id: LinearIssueID): Promise<LinearIssueObservation> {
    this.readCalls.push(id);
    const issue = this.issues.find((candidate) => candidate.issueID === id);
    if (issue === undefined) throw new Error("fake Linear issue not found");
    return issue;
  }
}
