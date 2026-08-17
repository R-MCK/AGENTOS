# Final whole-branch remediation report

Date: 2026-08-17
Worktree: `/Users/ryanmckay/Documents/Projects/AgentOS/.worktrees/tauri-migration`

## Remediated findings

- Build and verification scripts now fail closed when `ui/dist`,
  `ui/src-tauri/target`, their relevant parents, or bundle outputs are
  symlinked or resolve outside the intended UI subtree. The reproducible
  `bash script/test_tauri_preview_path_safety.sh` regression proves refusal
  before the simulated write; the full verification gate invokes it before
  frontend or Rust work.
- Source and authority trust copy is derived from the validated pair
  `snapshot.source`/`snapshot.authority`. Unknown values render warning tone,
  an unverified boundary, and withheld trust claims; they never claim local
  read-only/no-network authority.
- `PreviewControlCentreRepository` reconstructs every snapshot, task,
  evidence, inbox item, runner, and project from explicit safe fields, derives
  counters, and strips injected token/path/log/credential/runtime metadata.
- The canonical twelve exact-dimension JPEG route captures and SwiftUI
  reference are tracked in `docs/assets/tauri-preview-acceptance/`; report
  links now point to those durable assets and no superseded PNGs are tracked.
- `TaskSummary` uses the shared `runStateLabel`; `ui/README.md` now documents
  the AgentOS Tauri Preview and links the runbook and scope boundaries.

## Verification

- Frontend: 30 tests passed; typecheck, lint, and production build passed.
- Rust: `cargo test --locked` and `cargo check --locked` passed.
- `bash -n` passed for all preview scripts.
- Symlink regression passed for both `dist` and `target`.
- `bash script/verify_tauri_preview.sh` passed, including the packaged
  `AgentOS Tauri Preview.app` identity and unchanged SwiftUI bundle check.
- `git diff --check` passed.

Remaining UNKNOWNs are unchanged: reliable packaged native pointer/AX/process
coexistence proof, VoiceOver, exact FPS/latency and Work Map scale evidence,
signing/notarization/updater/universal-binary decisions, and live transport or
operational/provider/merge/deploy/production authority.
