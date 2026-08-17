# Task 7: Browser and packaged-app acceptance report

Date: 2026-08-17 (post-fix recapture)
Worktree: `/Users/ryanmckay/Documents/Projects/AgentOS/.worktrees/tauri-migration`
Verdict: PASS for browser acceptance and local packaged-build policy gates; native AX/pointer/coexistence proof is UNKNOWN because the Computer Use native pipe closed during the packaged-app interaction.

Focused follow-up: rechecked commit `e40645c` and recaptured all route evidence. The in-app browser was unavailable after reconnect attempts, so this bounded recapture used the connected Brave browser extension through the same browser-client workflow. No source regression was found.

## Follow-up visual defect fix

The visual review identified a P2 metadata concatenation defect on Projects and Runners: adjacent `<small>` elements were rendered without structural spacing, producing strings such as `Default branch: mainRequired gates...` and `Profiles...Offline...` in browser snapshots.

Fixed in the follow-up commit by grouping metadata into named semantic lists (`Project metadata` and `Runner metadata`) with explicit block/gap layout. Runner metadata now always includes truthful absolute `Last seen HH:MM UTC` evidence; offline health remains explicitly labeled `Offline` and no relative time is inferred.

Exact evidence:

```text
npm test -- --run src/features/preview-surfaces.test.tsx
Test Files  1 passed (1)
Tests  5 passed (5)

npm test
Test Files  5 passed (5)
Tests  28 passed (28)

npm run typecheck && npm run lint && npm run build
exit 0; production Vite build completed
```

The regression test asserts three separate metadata list items for Projects and named Runner metadata lists for all three fixture runners, including `Last seen 11:59 UTC`, `Last seen 11:59 UTC`, and `Last seen 10:00 UTC`.

## Browser acceptance

Started a bounded Vite server at `http://127.0.0.1:4173/` and stopped only that server after the run. The in-app browser was used first. No external browser, remote service, or credentials were involved.

Routes exercised at both `1280x800` and `390x844`:

- Overview: attention card, active/ready/runner metrics, recent tasks, Review Inbox routing.
- Work Map: bounded deferred notice, `No graph rendered`, native-preview reference wording.
- Inbox: three unresolved items only; approval/question/blocker semantics; no approve, mutate, or external-action controls.
- Tasks: list/detail selection, lifecycle states, typed evidence, PR handoff, human-only merge/deploy/provider/production boundary.
- Runners: bounded runner names, location, health, active task, profiles, and offline last-seen text.
- Projects: bounded repository, workflow mode, default branch, and required-gate fields.

Interactions verified:

- Selecting a task updates the detail surface and pressed/active state.
- Empty local-draft submission remains open and exposes `Outcome or task title is required`.
- New local draft dialog opens with the outcome field focused.
- Valid draft creation trims title/project, removes blank definition-of-done lines, inserts the draft at the top, and labels it `Draft`/non-canonical.
- Escape closes the local draft dialog without a repository mutation.
- Navigation remained local state-driven; browser console had no errors or warnings.
- Preview wording consistently states `Local preview`, deterministic fixture data, no network, no production authority, and human-only transitions.

Screenshots:

- [Overview desktop, 1280x800](<../../../docs/assets/tauri-preview-acceptance/overview-1280x800.jpg>)
- [Overview narrow, 390x844](<../../../docs/assets/tauri-preview-acceptance/overview-390x844.jpg>)
- [Work Map desktop, 1280x800](<../../../docs/assets/tauri-preview-acceptance/work-map-1280x800.jpg>)
- [Work Map narrow, 390x844](<../../../docs/assets/tauri-preview-acceptance/work-map-390x844.jpg>)
- [Inbox desktop, 1280x800](<../../../docs/assets/tauri-preview-acceptance/inbox-1280x800.jpg>)
- [Inbox narrow, 390x844](<../../../docs/assets/tauri-preview-acceptance/inbox-390x844.jpg>)
- [Tasks desktop, 1280x800](<../../../docs/assets/tauri-preview-acceptance/tasks-1280x800.jpg>)
- [Tasks narrow, 390x844](<../../../docs/assets/tauri-preview-acceptance/tasks-390x844.jpg>)
- [Runners desktop, 1280x800](<../../../docs/assets/tauri-preview-acceptance/runners-1280x800.jpg>)
- [Runners narrow, 390x844](<../../../docs/assets/tauri-preview-acceptance/runners-390x844.jpg>)
- [Projects desktop, 1280x800](<../../../docs/assets/tauri-preview-acceptance/projects-1280x800.jpg>)
- [Projects narrow, 390x844](<../../../docs/assets/tauri-preview-acceptance/projects-390x844.jpg>)

These canonical JPEG captures are tracked under `docs/assets/tauri-preview-acceptance/`.

The browser screenshot API returned JPEG bytes, so the canonical recaptures use `.jpg` extensions. JPEG header inspection confirmed every desktop image is exactly `1280x800` and every narrow image exactly `390x844`; the earlier `.png`-named artifacts are superseded and should not be used as evidence.

## Post-fix metadata separation

At both content viewports, Runners now exposes only runner metadata (`Profiles` and `Last seen`) under an accessible `Runner metadata` list, while Projects exposes only project metadata (`Repository`, `Default branch`, and `Required gates`) under `Project metadata`. The corrected desktop and narrow images are linked above. The browser console reported no errors or warnings.

## SwiftUI comparison

The existing native bundle was launched/inspected at `/Users/ryanmckay/Documents/Projects/AgentOS/dist/AgentOS.app` before the packaged check. Its Overview semantic content matches the preview: attention handoff, 2 active tasks, 1 ready-for-human task, 2/3 runners, and the same three recent task identities.

- [SwiftUI Overview reference](<../../../docs/assets/tauri-preview-acceptance/swiftui-overview-reference.jpeg>)

The light Tauri surface, distinct typography scale, responsive horizontal navigation at narrow widths, and different icon/color treatment are intentional preview implementation differences. Content hierarchy, authority wording, and status roles remain aligned. The SwiftUI app remains the default reference and rollback path.

## Build and packaged identity

`./script/verify_tauri_preview.sh` passed:

- frontend tests: 28 passed in 5 files;
- frontend typecheck, lint, and production build;
- Rust `cargo test --locked` and `cargo check --locked`;
- restrictive CSP and static no-command/no-plugin/no-native-permission assertions;
- Tauri macOS `.app` bundle build;
- SwiftUI bundle unchanged during the build.

Packaged metadata was read from `ui/src-tauri/target/release/bundle/macos/AgentOS Tauri Preview.app/Contents/Info.plist`:

- `CFBundleName`: `AgentOS Tauri Preview`
- `CFBundleIdentifier`: `com.ryanmckay.AgentOS.TauriPreview`

The packaged app was started through the native Computer Use channel and the first state response identified window/title `AgentOS Tauri Preview`, URL `tauri://localhost#/work-map`, and the deferred Work Map content. The native channel then closed before a reliable follow-up interaction or screenshot could be completed.

## Native acceptance status

UNKNOWN (not claimed):

- reliable packaged-app pointer/keyboard interaction after launch;
- native accessibility-tree/window proof for side-by-side coexistence;
- process-level coexistence proof beyond the transient app-list indication before the channel failure;
- VoiceOver acceptance;
- exact FPS/latency and 250/500-node Work Map performance;
- signing, notarization, updater, and universal-binary decisions;
- live transport/authentication/redaction/recovery or any operational, provider, merge, deploy, or production authority.

No source fix was needed during acceptance. No SwiftUI files, default launcher, native bundle, signing state, or external system were changed. Worktree source is clean after stopping the Vite server.
