# AgentOS

AgentOS is a personal cross-project control centre for dispatching, observing, and governing isolated software-delivery runs. The current repository contains the approved V1 design and the first native macOS client foundation.

## Current slice

- Native SwiftUI overview, inbox, task, runner, and project surfaces.
- Explicit run states and typed `PASS`, `FAIL`, and `UNKNOWN` evidence.
- Visible human-only authority boundaries after pull-request publication.
- Local draft-task creation backed by preview data.
- Focused store and domain tests.

The GUI is not yet connected to a control-plane API. Preview data is labelled in the application and is not presented as live task state.

## Run

Use the Codex **Run** action or:

```bash
./script/build_and_run.sh
```

The script builds a SwiftPM executable, stages a local `dist/AgentOS.app` bundle, and launches it as a foreground macOS application. It also supports `--verify`, `--debug`, `--logs`, and `--telemetry`.

## Test

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

The full Xcode toolchain is selected explicitly because this machine's active standalone Command Line Tools currently pair a newer Swift compiler with an older SDK.
