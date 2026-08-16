# Local factory integration-runner incident — 2026-08-16

## Scope and impact

This was a local-only test-runner incident. No production system, Linear workspace, GitHub repository, runner, or other external service was contacted.

An intended single-file command, `npm run test:integration -- temporal-shadow-recovery.test.ts`, expanded to a Vitest invocation with both the `test/integration` directory and the requested file as positional targets. It consequently also ran the pre-existing PostgreSQL factory-store integration suite.

## Observed evidence

The orchestrated read-only audit observed that `DATABASE_URL` was unset for the run. The pre-existing helper therefore selected the documented local development target `127.0.0.1:55432/agentos`.

The helper's confirmed behaviour before remediation was:

- run migrations against that selected database;
- `TRUNCATE` the five factory tables (`control_plane_events`, `shadow_decisions`, `admission_snapshots`, `eligibility_episodes`, and `linear_issue_observations`); and
- restart `control_plane_event_sequence`.

The audit then observed these post-run counts in the local `agentos` database:

| Table | Rows |
| --- | ---: |
| `admission_snapshots` | 2 |
| `control_plane_events` | 5 |
| `eligibility_episodes` | 2 |
| `linear_issue_observations` | 2 |
| `shadow_decisions` | 1 |

No restoration was attempted.

This evidence was observed by the orchestrated read-only audit; it was not independently re-run by the reviewer.

## Prevention change

- `test:integration` now uses an integration-only Vitest config, so a filename supplied after `--` is the only selected test target.
- Every PostgreSQL integration suite now receives a uniquely named `agentos_test_*` database created on the local compose PostgreSQL instance and drops that exact validated name on teardown.
- `resetFactoryDatabase` queries `current_database()` and refuses to run a migration or `TRUNCATE` unless the target name matches the guarded isolated-test pattern.
- A unit regression test asserts both the script/config shape and rejection of the configured `agentos` database name.

The corrected targeted recovery command is:

```bash
cd server
npm run test:integration -- temporal-shadow-recovery.test.ts
```
