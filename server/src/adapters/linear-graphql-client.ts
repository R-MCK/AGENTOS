export const LINEAR_GRAPHQL_ENDPOINT = "https://api.linear.app/graphql";

export type LinearFetch = (input: string, init?: RequestInit) => Promise<Response>;

export type LinearGraphQLErrorKind =
  | "rate_limited"
  | "http"
  | "graphql"
  | "invalid_response"
  | "network"
  | "out_of_scope"
  | "scope_not_configured"
  | "cursor_progress"
  | "truncated_labels"
  | "truncated_relationships";

/**
 * An intentionally small, credential-safe error from the Linear boundary.
 * Provider response bodies and GraphQL messages are never copied into it.
 */
export class LinearGraphQLError extends Error {
  readonly name = "LinearGraphQLError";

  constructor(
    readonly kind: LinearGraphQLErrorKind,
    readonly status?: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(`Linear GraphQL request ${kind}`);
  }
}

export type LinearGraphQLClientOptions = Readonly<{
  apiKey?: string;
  fetch?: LinearFetch;
}>;

export interface LinearGraphQLExecutor {
  execute<T>(query: string, variables: Readonly<Record<string, unknown>>): Promise<T>;
}

/** The only HTTP client exposed to the Linear read adapter. */
export class LinearGraphQLClient implements LinearGraphQLExecutor {
  private readonly fetchImpl: LinearFetch;
  private readonly apiKey?: string;

  constructor(options?: LinearGraphQLClientOptions);
  constructor(apiKey?: string, fetchImpl?: LinearFetch);
  constructor(
    optionsOrApiKey: LinearGraphQLClientOptions | string = {},
    legacyFetch?: LinearFetch,
  ) {
    if (typeof optionsOrApiKey === "string") {
      this.apiKey = optionsOrApiKey.length > 0 ? optionsOrApiKey : undefined;
      this.fetchImpl = legacyFetch ?? globalFetch();
      return;
    }

    this.apiKey = optionsOrApiKey.apiKey;
    this.fetchImpl = optionsOrApiKey.fetch ?? globalFetch();
  }

  async execute<T>(
    query: string,
    variables: Readonly<Record<string, unknown>>,
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(LINEAR_GRAPHQL_ENDPOINT, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(this.apiKey === undefined ? {} : { Authorization: this.apiKey }),
        },
        body: JSON.stringify({ query, variables }),
      });
    } catch {
      throw new LinearGraphQLError("network");
    }

    const successful = response.ok || (response.ok === undefined && response.status >= 200 && response.status < 300);
    if (!successful) {
      const retryAfterSeconds = response.status === 429
        ? retryAfter(response.headers)
        : undefined;
      throw new LinearGraphQLError(
        response.status === 429 ? "rate_limited" : "http",
        response.status,
        retryAfterSeconds,
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new LinearGraphQLError("invalid_response", response.status);
    }

    if (!isRecord(payload)) {
      throw new LinearGraphQLError("invalid_response", response.status);
    }

    if (Array.isArray(payload.errors) && payload.errors.length > 0) {
      const rateLimited = payload.errors.some(isRateLimitGraphQLError);
      throw new LinearGraphQLError(
        rateLimited ? "rate_limited" : "graphql",
        response.status,
        rateLimited ? retryAfter(response.headers) : undefined,
      );
    }

    if (!("data" in payload)) {
      throw new LinearGraphQLError("invalid_response", response.status);
    }

    return payload.data as T;
  }
}

function globalFetch(): LinearFetch {
  if (typeof globalThis.fetch !== "function") {
    throw new Error("Linear GraphQL fetch is unavailable");
  }
  return globalThis.fetch.bind(globalThis);
}

function retryAfter(headers: Headers | undefined): number | undefined {
  if (headers === undefined || typeof headers.get !== "function") return undefined;
  const value = headers.get("retry-after");
  if (value === null) return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

function isRateLimitGraphQLError(error: unknown): boolean {
  if (!isRecord(error)) return false;
  const extensions = error.extensions;
  if (!isRecord(extensions)) return false;
  const code = extensions.code;
  return typeof code === "string" && /rate[_-]?limit/i.test(code);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
