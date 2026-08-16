# AgentOS Tauri preview runbook

## Scope and authority

This runbook covers the isolated AgentOS Tauri Preview. It is a read-only,
repository-backed preview of the control-centre surfaces. It has no network
transport, no Tauri commands or plugins, no shell/filesystem/process/network
permissions, and no authority to approve, merge, deploy, change providers, or
activate production.

The native SwiftUI app remains the default reference and rollback path. The
preview has a distinct product name and bundle identifier:

```text
SwiftUI: AgentOS / com.ryanmckay.AgentOS
Tauri:   AgentOS Tauri Preview / com.ryanmckay.AgentOS.TauriPreview
```

Work Map remains explicitly deferred in the preview until its versioned
snapshot/event contract and interaction/performance gates are separately
approved. This preview does not establish operational, deployment, or
production evidence.

## Prerequisites

- macOS with Xcode and the SwiftUI `dist/AgentOS.app` available for side-by-side
  comparison;
- Node.js/npm with `ui/node_modules` installed;
- Rust/Cargo. On Apple Silicon Homebrew installations, the scripts prepend
  `/opt/homebrew/opt/rustup/bin` when that directory exists;
- no external service, credentials, database, provider, or production account
  is required.

Confirm the workspace before running a gate:

```bash
cd "$(git rev-parse --show-toplevel)"
git status --short
```

Run the complete local preview gate from the repository root:

```bash
./script/verify_tauri_preview.sh
```

That gate runs frontend tests, typecheck, lint, build, `cargo test --locked`,
`cargo check --locked`, static policy assertions, and the Tauri bundle build.
It verifies the packaged product identity, bundled-only navigation,
restrictive production CSP, empty native permissions, and the absence of Rust
commands/plugins and external transport in source and built assets.

To build only the preview bundle:

```bash
./script/build_tauri_preview.sh
```

The Tauri build invokes the frontend build and writes frontend assets under
`ui/dist`, then writes Tauri/Rust and packaged preview artifacts under
`ui/src-tauri/target`. It prints the resulting `TAURI_PREVIEW_APP` path on
macOS. It never calls `open`, never kills a process, and never removes or
replaces the native SwiftUI `dist/AgentOS.app`.

## Side-by-side launch

Launch the existing SwiftUI bundle directly when it already exists. This is
the safe coexistence path and does not rebuild or terminate an existing
SwiftUI process:

```bash
/usr/bin/open -n "./dist/AgentOS.app"
```

If a rebuild is needed, first use this non-killing build-only check. It writes
only SwiftPM scratch/build output and does not replace `dist/AgentOS.app`:

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
  swift build --scratch-path /private/tmp/agentos-swift-preview-build
```

The existing `script/build_and_run.sh` is not a safe side-by-side launcher: it
contains `pkill -x AgentOS` before rebuilding and can terminate a running
SwiftUI app. Only use it as a separately gated rebuild path after manually
quitting the SwiftUI app and confirming that no `AgentOS` process remains:

```bash
if pgrep -x AgentOS >/dev/null; then
  echo "Quit AgentOS before using build_and_run.sh" >&2
else
  ./script/build_and_run.sh
fi
```

Then launch the packaged preview separately, using its printed path:

```bash
/usr/bin/open -n \
  "./ui/src-tauri/target/release/bundle/macos/AgentOS Tauri Preview.app"
```

`open -n` starts a new application instance and does not replace the SwiftUI
launcher. Confirm the two windows/processes by their distinct titles and
bundle identifiers. Do not use `pkill AgentOS` for the preview: the names are
intentionally distinct, and terminating the native app would violate the
coexistence gate.

## Manual rollback and cleanup

Rollback means closing the preview window and returning to the existing
SwiftUI app. No source, default launcher, or SwiftUI bundle change is needed.

If preview build artifacts need to be removed, remove only the generated
Tauri target directory after closing the preview:

```bash
rm -rf \
  ./ui/src-tauri/target
```

This does not touch `dist/AgentOS.app`. Do not delete the SwiftUI bundle, change
its process, switch the default launcher, publish a package, sign/notarize, or
activate any external system as part of rollback.

## Known UNKNOWN gates

The following are intentionally not claimed by this preview runbook:

- VoiceOver and full native pointer/accessibility acceptance;
- exact performance, frame-rate, latency, and 250/500-node Work Map evidence;
- distribution signing, notarization, updater, and universal-binary decisions;
- live API transport, authentication, redaction, recovery, deployment,
  provider/IAM, merge, production activation, and operational authority.

These require separate evidence and approval. A green local preview gate does
not advance any of those gates.
