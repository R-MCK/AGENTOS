# Task 6 report: read-only Linear adapter and poll completeness

## Scope delivered

Implemented the read-only Linear GraphQL boundary in the requested files:

- `server/src/adapters/linear-graphql-client.ts`
  - Fixed endpoint `https://api.linear.app/graphql`.
  - Optional API-key header with no credential logging.
  - Safe HTTP, network, malformed-response, GraphQL, and rate-limit classification.
  - GraphQL `errors` are detected even when HTTP status is 200; response bodies and provider messages are never copied into thrown errors.
- `server/src/adapters/linear-read-adapter.ts`
  - Read-only `LinearReadAdapter` interface with only `listCandidates` and `readIssue`.
  - Filtered `issues` pagination with `first: 50`, `after`, configured team ID, and optional `updatedAt` watermark.
  - Safe projection of issue/state/label/assignee/priority/relationship/timestamp fields; descriptions are not queried.
  - `updatedAt` is the stable source revision and observation timestamp.
  - Any failed/truncated page returns `complete: false` while preserving already observed issues and the current cursor.
- `server/test/adapters/linear-graphql-client.test.ts`
  - Deterministic fake-fetch coverage for endpoint, pagination/filter variables, mapping, source revision, GraphQL 200 errors, rate limits, credential/error redaction, readIssue, and partial-poll incompleteness.
- `server/test/support/fake-linear-read-adapter.ts`
  - Deterministic read-only fake for the later shadow-factory tests.

No Linear mutation method, GitHub/runner seam, Swift file, live credential, or external provider call was added.

## TDD evidence

### RED

Command: `cd server && npm test -- linear-graphql-client.test.ts`

Result: failed before tests ran because `src/adapters/linear-graphql-client.js` did not exist.

### GREEN

Command: `cd server && npm test -- linear-graphql-client.test.ts`

Result: 1 test file and 5 tests passed.

## Full verification

- `cd server && npm test` — 8 test files and 43 tests passed.
- `cd server && npm run typecheck` — passed.
- `cd server && npm run build` — passed.
- `git diff --check` — passed.

## Self-review

Reviewed the complete untracked implementation against the Task 6 brief. The exported read contract has no mutation operation. The only network request is POST to the exact Linear GraphQL endpoint; its selection set excludes descriptions and mutation fields. Authorization is supplied only to the request header and never included in errors, poll results, or logs. Pagination stops only after a successful page with `hasNextPage: false`; page errors, malformed pageInfo, and mapping failures are fail-closed as `complete: false`, preserving episode non-closure semantics.

## Concerns / UNKNOWNs

- No live Linear credentials or provider schema call was available or required; actual provider acceptance of the selected read fields remains an external integration UNKNOWN.
- The adapter uses Linear `updatedAt` as both `sourceRevision` and `observedAt`, which is deterministic and stable for this polling boundary; no provider revision token was available in the approved brief.
- The GraphQL filter includes a nullable `updatedAt` watermark variable when no watermark is supplied. Deterministic contract tests cover the request shape; live provider validation remains outside this task.
- Thinkbox daily-note capture was attempted but the mounted vault rejected the write with `Operation not permitted`; no competing note store was created.
