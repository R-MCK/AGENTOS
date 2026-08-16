# AgentOS Tauri Preview Migration Plan

**Date:** 2026-08-16
**Status:** Approved for implementation by the user's instruction to proceed

## Scope

Add a Tauri v2 + React/Vite preview application for the existing non-Work-Map
control-centre surfaces. Keep the SwiftUI application as the default and real
rollback. Full Work Map parity, live API integration, distribution signing,
publication, and default cutover are separate gates.

## Global Constraints

1. Do not remove or repurpose `Package.swift`, `Sources/`, `Tests/`,
   `script/build_and_run.sh`, or `dist/AgentOS.app`.
2. The Tauri bundle uses the distinct name `AgentOS Tauri Preview` and bundle
   identifier `com.ryanmckay.AgentOS.TauriPreview`.
3. Every fixture-backed surface says `Local preview`; authority is
   `read_only`. `UNKNOWN` never becomes success.
4. The Tauri shell has no custom commands, plugins, HTTP client, remote URL,
   filesystem, shell, process, database, Temporal, runner, provider, or
   production authority.
5. Views depend on a typed `ControlCentreRepository`; they never call `fetch`
   or Tauri `invoke` directly.
6. Local draft creation is in-memory preview behavior only and is labelled as
   non-canonical.
7. Work Map remains visible as a deferred route pointing users to the native
   preview. Do not fabricate graph parity or map `/v1/factory/*` into a graph.
8. Use stable fixture identifiers and safe bounded fields only. Never include
   secrets, credentials, raw logs, worktree paths, or arbitrary metadata.
9. Use shadcn components where suitable, preserving semantic HTML, keyboard
   focus, reduced motion, contrast, and narrow/desktop layouts.
10. Keep implementation, native launch, publication, default switching, API
    integration, and production activation as separate gates.

## Task 1: Scaffold the isolated React/Vite and Tauri workspace

Create `ui/` with React, TypeScript, Vite, Vitest, Testing Library, Tailwind,
and shadcn. Pin dependencies and commit lockfiles. Place the standard Tauri v2
shell at `ui/src-tauri/` so `cd ui && npm run tauri:*` works without path
overrides. Configure a 1280x800 window with 1080x680 minimum, bundled assets,
restrictive CSP, empty capability permissions, no commands/plugins, and the
distinct preview name/identifier. Add explicit scripts for dev, build, test,
typecheck, and Tauri dev/build. Add a minimal shell smoke test.

Verification: frontend tests, frontend typecheck/build, `cargo test`, and
`cargo check` using the installed stable Rust toolchain.

## Task 2: Port the typed preview repository and state contract

Port the non-Work-Map domain types and semantic labels from
`TaskRecord.swift`, `ControlPlaneRecords.swift`, and `AgentOSStore.swift` into
transport-neutral TypeScript. Define `ControlCentreSnapshot`,
`DraftTaskInput`, and `ControlCentreRepository` with `loadSnapshot()` and
`createLocalDraft()`. Implement a deterministic in-memory preview repository,
derived counters, input normalization, and stable fixture IDs.

Tests must cover unknown evidence attention, actionable inbox count,
active/ready/runner counters, deterministic fixtures, trimmed title/project,
blank definition-line removal, local draft insertion, and safe payload fields.

## Task 3: Implement the app shell and shared accessible components

Port the section model and sidebar groups for Overview, Work Map, Inbox, Tasks,
Runners, and Projects. Add the preview banner, status pill, surface/metric
cards, empty state, authority boundary, loading/error handling, selection
persistence, and responsive shell. The Work Map destination renders a bounded
deferred notice only. Use the installed shadcn primitives after reading their
current docs; preserve visible focus and semantic labels.

Tests must cover all routes, source/authority wording, inbox count, selection,
keyboard navigation, the deferred Work Map state, and the absence of network
or Tauri command calls.

## Task 4: Port Overview, Inbox, Runners, and Projects

Implement repository-backed pages matching current preview semantics:
Overview shows the first unresolved inbox item, active/ready/online metrics,
and four recent tasks; Inbox filters resolved items and exposes no mutation;
Runners and Projects show only their current bounded summary fields. Preserve
the `Local preview` and human-authority truthfulness at every surface.

Tests must cover counts, routing from attention/recent task actions, resolved
item filtering, empty states, health/status text, and safe project fields.

## Task 5: Port Tasks, evidence, lifecycle, and local draft creation

Implement a responsive task list/detail surface, lifecycle states, success
criteria, typed evidence, PR handoff, failure/awaiting-input reconciliation,
and the explicit human-only merge/deploy/provider/production boundary. Add a
shadcn dialog for local draft creation with required outcome/project fields,
normalized definition-of-done lines, submit/escape/focus behavior, and clear
non-canonical wording.

Tests must cover task selection, lifecycle and evidence semantics, PR/human
gate copy, failure states, validation, normalized draft insertion at the top,
dialog keyboard behavior, and no external mutation.

## Task 6: Add reproducible preview verification and coexistence tooling

Add `script/verify_tauri_preview.sh`, `script/build_tauri_preview.sh`, and
`docs/runbooks/tauri-preview.md`. Verification must prove frontend artifacts,
the distinct bundle identifier, bundled-only navigation, restrictive CSP,
empty shell/filesystem/process/network permissions, and no Rust commands or
plugins. The build script must never replace `dist/AgentOS.app` or kill the
SwiftUI process. Document side-by-side launch and manual rollback.

Verification: complete frontend tests/typecheck/build, Rust tests/check,
Tauri bundle build, verification script, and unchanged Swift/server gates.

## Task 7: Browser and packaged-app acceptance

Run the Vite app and verify every route at 1280x800 and a narrow viewport.
Exercise navigation, task selection, local draft creation, validation,
keyboard focus, and the deferred Work Map route. Capture screenshots and
compare semantic content, density, status roles, and authority wording against
the existing SwiftUI reference. Then build and launch the Tauri preview bundle
and prove its process/window without switching the default app.

Record any unperformed VoiceOver, signing/notarization, exact performance, or
native pointer checks as `UNKNOWN`. Do not remove SwiftUI or change the default
launcher in this task.

## Deferred Gates

- A versioned Work Map snapshot/event contract and server projection.
- Full TypeScript projection/layout/interaction parity and 250/500 performance.
- Live read-only API transport, authentication, redaction, and recovery.
- Distribution signing, notarization, updater, universal binary decision.
- Tauri default switch and later SwiftUI removal after an explicit rollback
  window and separate user approval.
