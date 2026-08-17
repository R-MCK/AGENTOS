# AgentOS Tauri Preview

This folder contains the isolated React/Vite + Tauri v2 preview for the
non-Work-Map control-centre surfaces. The existing SwiftUI application remains
the default launcher and rollback path.

## Run locally

- Use the pinned dependencies in `package.json`; no template setup is required.
- The complete preview policy is documented in the runbook linked below.

From this directory:

```sh
npm install
npm run dev
npm test
npm run typecheck
npm run lint
npm run build
npm run tauri:dev
```

For complete policy, coexistence, build, and rollback instructions, see the
[Tauri preview runbook](../docs/runbooks/tauri-preview.md).

The preview is deterministic and repository-backed. It has no live transport,
Tauri commands, filesystem/process/network permissions, or authority to approve,
merge, deploy, change providers, or activate production. Work Map parity and
default-app cutover are separate, explicitly deferred gates.
