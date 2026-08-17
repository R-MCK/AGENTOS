#!/usr/bin/env bash
set -euo pipefail

# Full local gate for the Tauri preview. All assertions are fail-closed and
# target only the isolated ui/src-tauri build; this script never launches or
# terminates either app and never talks to an external service.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UI_DIR="$ROOT_DIR/ui"
TAURI_DIR="$UI_DIR/src-tauri"
TARGET_DIR="$TAURI_DIR/target"
CONFIG_PATH="$TAURI_DIR/tauri.conf.json"
CAPABILITIES_DIR="$TAURI_DIR/capabilities"
CAPABILITY_PATH="$CAPABILITIES_DIR/default.json"
DIST_DIR="$UI_DIR/dist"
SCRIPT_DIR="$ROOT_DIR/script"

die() {
  printf 'error: %s\n' "$1" >&2
  exit 1
}

source "$SCRIPT_DIR/tauri_preview_path_safety.sh"
tauri_preview_assert_safe_path "$ROOT_DIR" "$ROOT_DIR" "repository root"
tauri_preview_assert_safe_path "$UI_DIR" "$ROOT_DIR" "ui directory"
tauri_preview_assert_safe_path "$TAURI_DIR" "$UI_DIR" "ui/src-tauri directory"
tauri_preview_assert_safe_path "$DIST_DIR" "$UI_DIR" "ui/dist output"
tauri_preview_assert_safe_path "$TARGET_DIR" "$TAURI_DIR" "Tauri target output"
tauri_preview_assert_safe_path "$TARGET_DIR/release/bundle" "$TAURI_DIR" "Tauri bundle output"
tauri_preview_assert_safe_path "$CAPABILITIES_DIR" "$TAURI_DIR" "Tauri capabilities directory"

printf '%s\n' '== Path-safety regression =='
bash "$SCRIPT_DIR/test_tauri_preview_path_safety.sh"

if [[ -d "/opt/homebrew/opt/rustup/bin" ]]; then
  export PATH="/opt/homebrew/opt/rustup/bin:$PATH"
fi

RG_BIN="$(command -v rg || true)"
[[ -n "$RG_BIN" ]] || die "rg is required for fail-closed source and artifact scans"
command -v npm >/dev/null 2>&1 || die "npm is required"
command -v node >/dev/null 2>&1 || die "node is required"
command -v cargo >/dev/null 2>&1 || die "cargo is required after configuring the rustup PATH"
command -v rustc >/dev/null 2>&1 || die "rustc is required after configuring the rustup PATH"

[[ -f "$CONFIG_PATH" ]] || die "missing Tauri config: $CONFIG_PATH"
[[ -f "$CAPABILITY_PATH" ]] || die "missing default capability file: $CAPABILITY_PATH"
CAPABILITY_FILES="$(find "$CAPABILITIES_DIR" -type f -name '*.json' -print | LC_ALL=C sort)"
[[ "$CAPABILITY_FILES" == "$CAPABILITY_PATH" ]] || die "capabilities directory must contain only the allow-listed default.json"

printf '%s\n' '== Frontend tests =='
(cd "$UI_DIR" && npm test)
printf '%s\n' '== Frontend typecheck =='
(cd "$UI_DIR" && npm run typecheck)
printf '%s\n' '== Frontend lint =='
(cd "$UI_DIR" && npm run lint)
printf '%s\n' '== Frontend build =='
(cd "$UI_DIR" && npm run build)

printf '%s\n' '== Rust tests =='
(cd "$TAURI_DIR" && cargo test --locked)
printf '%s\n' '== Rust check =='
(cd "$TAURI_DIR" && cargo check --locked)

printf '%s\n' '== Static preview policy assertions =='
node --input-type=module - "$CONFIG_PATH" "$CAPABILITY_PATH" <<'NODE'
import fs from "node:fs";

const [configPath, capabilityPath] = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const capability = JSON.parse(fs.readFileSync(capabilityPath, "utf8"));

const fail = (message) => {
  console.error(`error: ${message}`);
  process.exit(1);
};

if (config.productName !== "AgentOS Tauri Preview") fail("unexpected productName");
if (config.identifier !== "com.ryanmckay.AgentOS.TauriPreview") fail("unexpected Tauri bundle identifier");
if (config.build?.frontendDist !== "../dist") fail("frontendDist must be the bundled ui/dist directory");
if (config.build?.devUrl !== "http://localhost:5173") fail("devUrl must remain local-only");
if (config.build?.url !== undefined) fail("remote build URL is not allowed");
if (config.bundle?.active !== true) fail("preview bundling must be active");
if (config.app?.windows?.[0]?.title !== "AgentOS Tauri Preview") fail("unexpected preview window title");
if (config.plugins !== undefined) fail("Tauri plugins must remain absent");

const parseCsp = (value, label) => {
  if (typeof value !== "string" || value.trim() === "") fail(`${label} CSP is missing`);
  const directives = new Map();
  for (const directive of value.split(";")) {
    const tokens = directive.trim().split(/\s+/).filter(Boolean);
    if (tokens.length > 0) directives.set(tokens[0], tokens.slice(1));
  }
  return directives;
};

const csp = parseCsp(config.app?.security?.csp, "production");
const devCsp = parseCsp(config.app?.security?.devCsp, "development");
const required = {
  "default-src": ["'self'"],
  "connect-src": ["'self'"],
  "object-src": ["'none'"],
  "base-uri": ["'none'"],
  "form-action": ["'none'"],
};
for (const [name, expected] of Object.entries(required)) {
  if (JSON.stringify(csp.get(name)) !== JSON.stringify(expected)) fail(`production CSP ${name} must be ${expected.join(" ")}`);
}
for (const [name, tokens] of csp) {
  if (tokens.includes("*")) fail(`production CSP ${name} cannot contain a wildcard`);
  if (tokens.some((token) => (/^https?:\/\//.test(token) && token !== "https://asset.localhost") || /^wss?:\/\//.test(token))) {
    fail(`production CSP ${name} cannot allow a remote origin`);
  }
}
if (devCsp.get("connect-src")?.some((token) => token !== "'self'" && token !== "http://localhost:5173" && token !== "ws://localhost:5173")) {
  fail("development CSP may only add the local Vite origin and websocket");
}

if (!Array.isArray(capability.permissions) || capability.permissions.length !== 0) {
  fail("default Tauri capability permissions must be empty");
}
if (!Array.isArray(capability.windows) || capability.windows.length !== 1 || capability.windows[0] !== "main") {
  fail("default capability must target only the main window");
}
if (capability.identifier !== "default") fail("unexpected default capability identifier");
NODE

if "$RG_BIN" -n --glob '*.rs' 'tauri::command|generate_handler!|invoke_handler|\.plugin\s*\(' "$TAURI_DIR/src" >/dev/null 2>&1; then
  die "Rust commands or plugins are present"
fi
if "$RG_BIN" -n --glob '*.json' '"(shell|fs|process|http|sql|notification|dialog):' "$CAPABILITIES_DIR" >/dev/null 2>&1; then
  die "native shell/filesystem/process/network capability permissions are present"
fi
if "$RG_BIN" -n --glob '!*.test.*' --glob '!*.map' 'fetch\s*\(|invoke\s*\(|XMLHttpRequest|WebSocket|https?://|@tauri-apps/api' "$UI_DIR/src" "$TAURI_DIR/src" >/dev/null 2>&1; then
  die "preview source contains external transport or remote integration"
fi
if "$RG_BIN" -n --glob '!*.test.*' 'BrowserRouter|window\.open|location\.(assign|replace)' "$UI_DIR/src" >/dev/null 2>&1; then
  die "preview source contains non-bundled navigation"
fi

printf '%s\n' '== Tauri bundle build =='
"$SCRIPT_DIR/build_tauri_preview.sh"

[[ -d "$DIST_DIR" ]] || die "frontend build output is missing: $DIST_DIR"
[[ -f "$DIST_DIR/index.html" ]] || die "frontend bundle index is missing: $DIST_DIR/index.html"
if "$RG_BIN" -n --glob '*.html' 'https?://|wss?://' "$DIST_DIR" >/dev/null 2>&1; then
  die "built preview HTML contains a remote navigation or asset origin"
fi
# Bundlers and React may include generic preload/error helper strings in the
# compiled JavaScript. Assert application transport markers instead of
# rejecting those framework internals as network integration.
if "$RG_BIN" -n --glob '*.js' '[/](v1|api)[/]|graphql|XMLHttpRequest|WebSocket|@tauri-apps/api|invoke\s*\(' "$DIST_DIR" >/dev/null 2>&1; then
  die "built preview contains external transport or remote integration"
fi

if [[ "$(uname -s)" == "Darwin" ]]; then
  PREVIEW_APP="$(find "$TARGET_DIR/release/bundle" -type d -name '*.app' -print -quit)"
  [[ -n "$PREVIEW_APP" ]] || die "missing packaged Tauri preview app"
  [[ -f "$PREVIEW_APP/Contents/Info.plist" ]] || die "packaged preview Info.plist is missing"
  PRODUCT_ID="$(/usr/bin/plutil -extract CFBundleIdentifier raw -o - "$PREVIEW_APP/Contents/Info.plist")"
  PRODUCT_NAME="$(/usr/bin/plutil -extract CFBundleName raw -o - "$PREVIEW_APP/Contents/Info.plist")"
  [[ "$PRODUCT_ID" == "com.ryanmckay.AgentOS.TauriPreview" ]] || die "packaged bundle identifier is not distinct: $PRODUCT_ID"
  [[ "$PRODUCT_NAME" == "AgentOS Tauri Preview" ]] || die "packaged bundle name is unexpected: $PRODUCT_NAME"
  [[ "$PREVIEW_APP" != "$ROOT_DIR/dist/AgentOS.app" ]] || die "packaged preview resolved to the SwiftUI bundle"
  printf 'Verified packaged preview: %s\n' "$PREVIEW_APP"
else
  printf '%s\n' "Packaged macOS identity checks are UNKNOWN on $(uname -s)."
fi

printf '%s\n' 'Tauri preview verification passed.'
