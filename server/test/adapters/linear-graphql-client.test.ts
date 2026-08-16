import { describe, expect, it } from "vitest";
import {
  LinearGraphQLError,
  LinearGraphQLClient,
} from "../../src/adapters/linear-graphql-client.js";
import {
  LinearReadAdapter,
  type LinearCandidateRequest,
} from "../../src/adapters/linear-read-adapter.js";
import { issueID } from "../../src/domain/ids.js";

type RequestRecord = {
  url: string;
  init: RequestInit;
  body: { query: string; variables: Record<string, unknown> };
};

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    json: async () => body,
  } as Response;
}

function page(nodes: unknown[], hasNextPage = false, endCursor: string | null = null) {
  return {
    data: {
      issues: {
        nodes,
        pageInfo: { hasNextPage, endCursor },
      },
    },
  };
}

const issueNode = {
  id: "issue-1",
  identifier: "FIL-1",
  title: "Read-only adapter",
  team: { id: "team-filecopia" },
  project: { id: "project-filecopia" },
  state: { name: "Todo", type: "unstarted" },
  labels: {
    nodes: [{ name: "triaged" }],
    pageInfo: { hasNextPage: false, endCursor: null },
  },
  assignee: null,
  priority: 2,
  updatedAt: "2026-08-16T09:00:00.000Z",
  relations: {
    nodes: [{ type: "blocks", relatedIssue: { id: "issue-2" } }],
    pageInfo: { hasNextPage: false, endCursor: null },
  },
};

describe("Linear GraphQL read adapter", () => {
  it("uses the exact endpoint, filtered first-50 pagination, and maps issue revisions", async () => {
    const requests: RequestRecord[] = [];
    const fetchImpl = async (url: string | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as RequestRecord["body"];
      requests.push({ url: String(url), init: init ?? {}, body });
      return requests.length === 1
        ? response(page([issueNode], true, "cursor-1"))
        : response(page([{ ...issueNode, id: "issue-2", identifier: "FIL-2" }]));
    };

    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }));
    const request: LinearCandidateRequest = {
      teamID: "team-filecopia",
      projectID: "project-filecopia",
      updatedAt: "2026-08-15T00:00:00.000Z",
    };
    const result = await adapter.listCandidates(request);

    expect(requests).toHaveLength(2);
    expect(requests[0]?.url).toBe("https://api.linear.app/graphql");
    expect(requests[0]?.body.query).toContain("issues(first: $first, after: $after");
    expect(requests[0]?.body.variables).toMatchObject({
      first: 50,
      after: null,
      teamID: "team-filecopia",
      projectID: "project-filecopia",
      updatedAt: "2026-08-15T00:00:00.000Z",
    });
    expect(requests[1]?.body.variables).toMatchObject({ first: 50, after: "cursor-1" });
    expect(result.complete).toBe(true);
    expect(result.nextCursor).toBeNull();
    expect(result.issues[0]).toMatchObject({
      issueID: issueID("issue-1"),
      identifier: "FIL-1",
      teamID: "team-filecopia",
      projectID: "project-filecopia",
      status: "Todo",
      statusType: "unstarted",
      labels: ["triaged"],
      priority: 2,
      sourceRevision: "2026-08-16T09:00:00.000Z",
      observedAt: "2026-08-16T09:00:00.000Z",
      relationships: [{ issueID: issueID("issue-2"), kind: "blocks" }],
    });
    expect(requests[0]?.body.query.toLowerCase()).not.toContain("description");
  });

  it("starts from a supplied cursor and makes GraphQL errors incomplete even on HTTP 200", async () => {
    const requests: RequestRecord[] = [];
    const fetchImpl = async (url: string | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as RequestRecord["body"];
      requests.push({ url: String(url), init: init ?? {}, body });
      return response({ errors: [{ message: "credential should not escape" }] });
    };

    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }));
    const result = await adapter.listCandidates({
      teamID: "team-filecopia",
      projectID: "project-filecopia",
      cursor: "cursor-9",
    });

    expect(requests[0]?.body.variables).toMatchObject({ first: 50, after: "cursor-9" });
    expect(result).toMatchObject({ complete: false, issues: [], error: { kind: "graphql" } });
    expect(JSON.stringify(result)).not.toContain("credential should not escape");
  });

  it("classifies rate limits without exposing response text or credentials", async () => {
    const fetchImpl = async () => response({ error: "Authorization: secret-token" }, 429);
    const client = new LinearGraphQLClient({ apiKey: "secret-token", fetch: fetchImpl });

    await expect(client.execute("query Test { viewer { id } }", {})).rejects.toMatchObject({
      kind: "rate_limited",
      status: 429,
    });
    await expect(client.execute("query Test { viewer { id } }", {})).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(LinearGraphQLError);
      return !String(error).includes("secret-token");
    });
  });

  it("marks the complete poll false when a later page fails", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return calls === 1
        ? response(page([issueNode], true, "cursor-1"))
        : response({ errors: [{ message: "internal detail" }] });
    };

    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }));
    const result = await adapter.listCandidates({ teamID: "team-filecopia", projectID: "project-filecopia" });

    expect(result.complete).toBe(false);
    expect(result.issues).toHaveLength(1);
    expect(result.nextCursor).toBe("cursor-1");
  });

  it("reads one issue through the same safe projection", async () => {
    const fetchImpl = async () => response({ data: { issue: issueNode } });
    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }), {
      teamID: "team-filecopia",
      projectID: "project-filecopia",
    });

    await expect(adapter.readIssue(issueID("issue-1"))).resolves.toMatchObject({
      identifier: "FIL-1",
      sourceRevision: "2026-08-16T09:00:00.000Z",
    });
  });

  it("treats truncated labels as incomplete for list polls and fails direct reads closed", async () => {
    const truncatedLabels = {
      ...issueNode,
      labels: {
        nodes: [{ name: "triaged" }],
        pageInfo: { hasNextPage: true, endCursor: "label-cursor-1" },
      },
    };
    const listAdapter = new LinearReadAdapter(new LinearGraphQLClient({
      fetch: async () => response(page([truncatedLabels])),
    }));
    const directAdapter = new LinearReadAdapter(new LinearGraphQLClient({
      fetch: async () => response({ data: { issue: truncatedLabels } }),
    }), { teamID: "team-filecopia", projectID: "project-filecopia" });

    await expect(listAdapter.listCandidates({ teamID: "team-filecopia", projectID: "project-filecopia" }))
      .resolves.toMatchObject({ complete: false, issues: [], error: { kind: "truncated_labels" } });
    await expect(directAdapter.readIssue(issueID("issue-1"))).rejects.toMatchObject({ kind: "truncated_labels" });
  });

  it("rejects malformed label pagination evidence rather than inferring triaged eligibility", async () => {
    const missingCursor = {
      ...issueNode,
      labels: {
        nodes: [{ name: "triaged" }],
        pageInfo: { hasNextPage: true, endCursor: null },
      },
    };
    const adapter = new LinearReadAdapter(new LinearGraphQLClient({
      fetch: async () => response(page([missingCursor])),
    }));

    await expect(adapter.listCandidates({ teamID: "team-filecopia", projectID: "project-filecopia" }))
      .resolves.toMatchObject({ complete: false, issues: [], error: { kind: "truncated_labels" } });
  });

  it("rejects an empty label cursor even when the provider says labels are complete", async () => {
    const inconsistentLabels = {
      ...issueNode,
      labels: {
        nodes: [{ name: "triaged" }],
        pageInfo: { hasNextPage: false, endCursor: "" },
      },
    };
    const adapter = new LinearReadAdapter(new LinearGraphQLClient({
      fetch: async () => response(page([inconsistentLabels])),
    }));

    await expect(adapter.listCandidates({ teamID: "team-filecopia", projectID: "project-filecopia" }))
      .resolves.toMatchObject({ complete: false, issues: [], error: { kind: "truncated_labels" } });
  });

  it("rejects a direct read outside the configured team and project scope", async () => {
    const fetchImpl = async () => response({
      data: { issue: { ...issueNode, team: { id: "team-other" } } },
    });
    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }), {
      teamID: "team-filecopia",
      projectID: "project-filecopia",
    });

    await expect(adapter.readIssue(issueID("issue-1"))).rejects.toMatchObject({ kind: "out_of_scope" });
  });

  it("rejects a direct read outside the configured project even on the right team", async () => {
    const fetchImpl = async () => response({
      data: { issue: { ...issueNode, project: { id: "project-other" } } },
    });
    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }), {
      teamID: "team-filecopia",
      projectID: "project-filecopia",
    });

    await expect(adapter.readIssue(issueID("issue-1"))).rejects.toMatchObject({ kind: "out_of_scope" });
  });

  it("marks a poll incomplete when Linear reports no cursor progress", async () => {
    const fetchImpl = async () => response(page([issueNode], true, ""));
    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }));

    const result = await adapter.listCandidates({ teamID: "team-filecopia", projectID: "project-filecopia" });

    expect(result).toMatchObject({ complete: false, error: { kind: "cursor_progress" } });
    expect(result.issues).toHaveLength(1);
  });

  it("marks a poll incomplete when the next cursor repeats", async () => {
    const fetchImpl = async () => response(page([issueNode], true, "cursor-1"));
    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }));

    const result = await adapter.listCandidates({
      teamID: "team-filecopia",
      projectID: "project-filecopia",
      cursor: "cursor-1",
    });

    expect(result).toMatchObject({ complete: false, error: { kind: "cursor_progress" } });
    expect(result.issues).toHaveLength(1);
  });

  it("marks a poll incomplete when pagination cursors cycle across pages", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return calls === 1
        ? response(page([issueNode], true, "cursor-a"))
        : calls === 2
          ? response(page([issueNode], true, "cursor-b"))
          : response(page([issueNode], true, "cursor-a"));
    };
    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }));

    const result = await adapter.listCandidates({ teamID: "team-filecopia", projectID: "project-filecopia" });

    expect(calls).toBe(3);
    expect(result).toMatchObject({ complete: false, error: { kind: "cursor_progress" } });
  });

  it("treats a supplied resume cursor as already seen", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return calls === 1
        ? response(page([issueNode], true, "cursor-b"))
        : response(page([issueNode], true, "cursor-a"));
    };
    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }));

    const result = await adapter.listCandidates({
      teamID: "team-filecopia",
      projectID: "project-filecopia",
      cursor: "cursor-a",
    });

    expect(calls).toBe(2);
    expect(result).toMatchObject({ complete: false, error: { kind: "cursor_progress" } });
  });

  it("marks a poll incomplete when relationships have another page", async () => {
    const fetchImpl = async () => response(page([{
      ...issueNode,
      relations: {
        ...issueNode.relations,
        pageInfo: { hasNextPage: true, endCursor: "relation-1" },
      },
    }]));
    const adapter = new LinearReadAdapter(new LinearGraphQLClient({ fetch: fetchImpl }));

    const result = await adapter.listCandidates({ teamID: "team-filecopia", projectID: "project-filecopia" });

    expect(result).toMatchObject({ complete: false, issues: [], error: { kind: "truncated_relationships" } });
  });
});
