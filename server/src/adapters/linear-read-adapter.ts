import type { LinearIssueObservation, IssueRelationship } from "../domain/factory-records.js";
import { isoTimestamp, issueID, type ISOTimestamp, type LinearIssueID } from "../domain/ids.js";
import {
  LinearGraphQLError,
  LinearGraphQLClient,
  type LinearGraphQLExecutor,
  type LinearGraphQLClientOptions,
} from "./linear-graphql-client.js";

export type LinearCandidateRequest = Readonly<{
  teamID: string;
  projectID: string;
  cursor?: string | null;
  updatedAt?: ISOTimestamp | string | null;
}>;

export type LinearReadScope = Readonly<{
  teamID: string;
  projectID: string;
}>;

export type LinearReadAdapterOptions = Readonly<LinearGraphQLClientOptions & LinearReadScope & {
  client?: LinearGraphQLExecutor;
}>;

export type LinearPollError = Readonly<{
  kind: LinearGraphQLError["kind"];
  status?: number;
  retryAfterSeconds?: number;
}>;

export type LinearPollResult = Readonly<{
  issues: readonly LinearIssueObservation[];
  complete: boolean;
  nextCursor?: string | null;
  error?: LinearPollError;
}>;

export interface LinearReadAdapterContract {
  listCandidates(request: LinearCandidateRequest): Promise<LinearPollResult>;
  readIssue(id: LinearIssueID): Promise<LinearIssueObservation>;
}

/**
 * Read-only Linear source boundary. The interface deliberately contains no
 * assignment, status, comment, release, or other mutation operation.
 */
export interface LinearReadAdapter extends LinearReadAdapterContract {}

/** Filtered, paginated FileCopia issue reader backed by Linear GraphQL. */
export class LinearGraphQLReadAdapter implements LinearReadAdapter {
  private readonly client: LinearGraphQLExecutor;
  private readonly configuredScope?: LinearReadScope;

  constructor(
    client?: LinearGraphQLExecutor | LinearGraphQLClientOptions | LinearReadAdapterOptions,
    scope?: LinearReadScope,
  ) {
    if (client !== undefined && "execute" in client) {
      this.client = client;
      this.configuredScope = scope;
      return;
    }

    if (client !== undefined && "teamID" in client && "projectID" in client) {
      this.configuredScope = { teamID: client.teamID, projectID: client.projectID };
      this.client = client.client ?? new LinearGraphQLClient(client);
      return;
    }

    this.configuredScope = scope;
    this.client = new LinearGraphQLClient((client ?? {}) as LinearGraphQLClientOptions);
  }

  async listCandidates(request: LinearCandidateRequest): Promise<LinearPollResult> {
    const issues: LinearIssueObservation[] = [];
    let cursor = request.cursor ?? null;
    const seenEndCursors = new Set<string>(cursor === null ? [] : [cursor]);

    if (
      this.configuredScope !== undefined &&
      (request.teamID !== this.configuredScope.teamID || request.projectID !== this.configuredScope.projectID)
    ) {
      return { issues, complete: false, nextCursor: cursor, error: { kind: "out_of_scope" } };
    }

    while (true) {
      try {
        const data = await this.client.execute<LinearIssuesData>(
          LIST_ISSUES_QUERY,
          {
            first: 50,
            after: cursor,
            teamID: request.teamID,
            projectID: request.projectID,
            updatedAt: request.updatedAt ?? null,
          },
        );
        const page = pageFrom(data);
        issues.push(...page.nodes.map((node) => mapIssue(node, request)));

        if (!page.pageInfo.hasNextPage) {
          return { issues, complete: true, nextCursor: null };
        }

        if (
          page.pageInfo.endCursor === null ||
          page.pageInfo.endCursor.trim().length === 0 ||
          page.pageInfo.endCursor === cursor ||
          seenEndCursors.has(page.pageInfo.endCursor)
        ) {
          return {
            issues,
            complete: false,
            nextCursor: cursor,
            error: { kind: "cursor_progress" },
          };
        }
        seenEndCursors.add(page.pageInfo.endCursor);
        cursor = page.pageInfo.endCursor;
      } catch (error) {
        return {
          issues,
          complete: false,
          nextCursor: cursor,
          error: safePollError(error),
        };
      }
    }
  }

  async readIssue(id: LinearIssueID): Promise<LinearIssueObservation> {
    if (this.configuredScope === undefined) {
      throw new LinearGraphQLError("scope_not_configured");
    }
    const data = await this.client.execute<LinearIssueData>(READ_ISSUE_QUERY, { id });
    if (!isRecord(data) || !isRecord(data.issue)) {
      throw new LinearGraphQLError("invalid_response");
    }
    return mapIssue(data.issue, this.configuredScope);
  }
}

// Keep a convenient value export alongside the interface type without
// merging the implementation's private state into the read contract.
export const LinearReadAdapter = LinearGraphQLReadAdapter;

export const LIST_ISSUES_QUERY = `
query FileCopiaIssues($first: Int!, $after: String, $teamID: ID!, $projectID: ID!, $updatedAt: DateTime) {
  issues(first: $first, after: $after, filter: {
    team: { id: { eq: $teamID } }
    project: { id: { eq: $projectID } }
    updatedAt: { gte: $updatedAt }
  }) {
    nodes {
      id
      identifier
      title
      team { id }
      project { id }
      state { name type }
      labels(first: 50) {
        nodes { name }
        pageInfo { hasNextPage endCursor }
      }
      assignee { id }
      priority
      updatedAt
      relations(first: 50) {
        nodes { type relatedIssue { id } }
        pageInfo { hasNextPage endCursor }
      }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

export const READ_ISSUE_QUERY = `
query FileCopiaIssue($id: ID!) {
  issue(id: $id) {
    id
    identifier
    title
    team { id }
    project { id }
    state { name type }
    labels(first: 50) {
      nodes { name }
      pageInfo { hasNextPage endCursor }
    }
    assignee { id }
    priority
    updatedAt
    relations(first: 50) {
      nodes { type relatedIssue { id } }
      pageInfo { hasNextPage endCursor }
    }
  }
}`;

type LinearIssuesData = Readonly<{
  issues: unknown;
}>;

type LinearIssueData = Readonly<{
  issue: unknown;
}>;

type IssuePage = Readonly<{
  nodes: readonly unknown[];
  pageInfo: Readonly<{ hasNextPage: boolean; endCursor: string | null }>;
}>;

function pageFrom(data: LinearIssuesData): IssuePage {
  if (!isRecord(data) || !isRecord(data.issues)) {
    throw new LinearGraphQLError("invalid_response");
  }
  const nodes = data.issues.nodes;
  const pageInfo = data.issues.pageInfo;
  if (!Array.isArray(nodes) || !isRecord(pageInfo)) {
    throw new LinearGraphQLError("invalid_response");
  }
  const hasNextPage = pageInfo.hasNextPage;
  const endCursor = pageInfo.endCursor;
  if (typeof hasNextPage !== "boolean" || (endCursor !== null && typeof endCursor !== "string")) {
    throw new LinearGraphQLError("invalid_response");
  }
  return { nodes, pageInfo: { hasNextPage, endCursor } };
}

function mapIssue(value: unknown, scope: LinearReadScope): LinearIssueObservation {
  if (!isRecord(value)) throw new LinearGraphQLError("invalid_response");
  const id = stringField(value, "id");
  const identifier = stringField(value, "identifier");
  const title = stringField(value, "title");
  const teamID = nestedStringField(value, "team", "id");
  const projectID = nestedStringField(value, "project", "id");
  if (teamID !== scope.teamID || projectID !== scope.projectID) {
    throw new LinearGraphQLError("out_of_scope");
  }
  const state = value.state;
  if (!isRecord(state)) throw new LinearGraphQLError("invalid_response");
  const status = stringField(state, "name");
  const statusType = stringField(state, "type");
  const updatedAt = isoTimestamp(stringField(value, "updatedAt"));

  const labels = mapLabels(value.labels);
  const assignee = value.assignee;
  const assigneeID = assignee === null ? null : nestedStringField(value, "assignee", "id");
  const priority = value.priority === null ? null : value.priority;
  if (priority !== null && (typeof priority !== "number" || !Number.isFinite(priority))) {
    throw new LinearGraphQLError("invalid_response");
  }

  return {
    issueID: issueID(id),
    identifier,
    teamID,
    projectID,
    title,
    labels,
    assigneeID,
    status,
    statusType,
    priority,
    sourceRevision: updatedAt,
    observedAt: updatedAt,
    updatedAt,
    relationships: mapRelationships(value.relations ?? value.issueRelations),
  };
}

function mapLabels(value: unknown): readonly string[] {
  if (!isRecord(value) || !Array.isArray(value.nodes)) {
    throw new LinearGraphQLError("invalid_response");
  }
  const pageInfo = value.pageInfo;
  if (!isRecord(pageInfo) || typeof pageInfo.hasNextPage !== "boolean") {
    throw new LinearGraphQLError("truncated_labels");
  }
  if (
    (pageInfo.endCursor !== null && typeof pageInfo.endCursor !== "string")
    || (typeof pageInfo.endCursor === "string" && pageInfo.endCursor.trim().length === 0)
    || pageInfo.hasNextPage
  ) {
    throw new LinearGraphQLError("truncated_labels");
  }
  return value.nodes.map((label) => {
    if (!isRecord(label)) throw new LinearGraphQLError("invalid_response");
    return stringField(label, "name");
  });
}

function mapRelationships(value: unknown): readonly IssueRelationship[] {
  if (value === undefined || value === null) return [];
  if (!isRecord(value) || !Array.isArray(value.nodes) || !isRecord(value.pageInfo)) {
    throw new LinearGraphQLError("invalid_response");
  }
  if (typeof value.pageInfo.hasNextPage !== "boolean") {
    throw new LinearGraphQLError("invalid_response");
  }
  if (value.pageInfo.hasNextPage) {
    throw new LinearGraphQLError("truncated_relationships");
  }
  return value.nodes.map((relationship) => {
    if (!isRecord(relationship)) throw new LinearGraphQLError("invalid_response");
    const relatedIssue = relationship.relatedIssue;
    if (!isRecord(relatedIssue)) throw new LinearGraphQLError("invalid_response");
    return {
      issueID: issueID(stringField(relatedIssue, "id")),
      kind: stringField(relationship, "type"),
    };
  });
}

function stringField(value: Record<string, unknown>, field: string): string {
  const result = value[field];
  if (typeof result !== "string" || result.length === 0) {
    throw new LinearGraphQLError("invalid_response");
  }
  return result;
}

function nestedStringField(value: Record<string, unknown>, objectField: string, field: string): string {
  const nested = value[objectField];
  if (!isRecord(nested)) throw new LinearGraphQLError("invalid_response");
  return stringField(nested, field);
}

function safePollError(error: unknown): LinearPollError {
  if (error instanceof LinearGraphQLError) {
    return {
      kind: error.kind,
      ...(error.status === undefined ? {} : { status: error.status }),
      ...(error.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: error.retryAfterSeconds }),
    };
  }
  return { kind: "invalid_response" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
