#!/usr/bin/env bash
set -euo pipefail

# Build the isolated Tauri preview bundle. This script deliberately does not
# open, terminate, replace, or otherwise modify the native SwiftUI bundle.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UI_DIR="$ROOT_DIR/ui"
TAURI_DIR="$UI_DIR/src-tauri"
TARGET_DIR="$TAURI_DIR/target"
BUNDLE_DIR="$TARGET_DIR/release/bundle"
SWIFT_APP="$ROOT_DIR/dist/AgentOS.app"
SCRIPT_DIR="$ROOT_DIR/script"

die() {
  printf 'error: %s\n' "$1" >&2
  exit 1
}

source "$SCRIPT_DIR/tauri_preview_path_safety.sh"
tauri_preview_assert_safe_path "$ROOT_DIR" "$ROOT_DIR" "repository root"
tauri_preview_assert_safe_path "$UI_DIR" "$ROOT_DIR" "ui directory"
tauri_preview_assert_safe_path "$TAURI_DIR" "$UI_DIR" "ui/src-tauri directory"
tauri_preview_assert_safe_path "$UI_DIR/dist" "$UI_DIR" "ui/dist output"
tauri_preview_assert_safe_path "$TARGET_DIR" "$TAURI_DIR" "Tauri target output"
tauri_preview_assert_safe_path "$BUNDLE_DIR" "$TAURI_DIR" "Tauri bundle output"

# Homebrew's rustup toolchain is not always on PATH in a non-interactive shell.
if [[ -d "/opt/homebrew/opt/rustup/bin" ]]; then
  export PATH="/opt/homebrew/opt/rustup/bin:$PATH"
fi

command -v npm >/dev/null 2>&1 || die "npm is required"
command -v cargo >/dev/null 2>&1 || die "cargo is required after configuring the rustup PATH"
command -v rustc >/dev/null 2>&1 || die "rustc is required after configuring the rustup PATH"

[[ -f "$UI_DIR/package.json" ]] || die "missing UI package manifest: $UI_DIR/package.json"
[[ -f "$TAURI_DIR/tauri.conf.json" ]] || die "missing Tauri config: $TAURI_DIR/tauri.conf.json"
[[ -f "$TAURI_DIR/Cargo.toml" ]] || die "missing Rust manifest: $TAURI_DIR/Cargo.toml"

snapshot_swift_bundle() {
  if [[ ! -e "$SWIFT_APP" ]]; then
    printf '%s\n' 'absent'
    return
  fi

  [[ -d "$SWIFT_APP" ]] || die "SwiftUI path is not an app bundle: $SWIFT_APP"
  find "$SWIFT_APP" -type f -exec shasum -a 256 {} + | LC_ALL=C sort
}

swift_bundle_before="$(snapshot_swift_bundle)"

# Keep Cargo output inside the Tauri project. In particular, never allow an
# inherited target directory to resolve to the root SwiftUI dist directory.
export CARGO_TARGET_DIR="$TARGET_DIR"
[[ "$CARGO_TARGET_DIR" != "$ROOT_DIR/dist"* ]] || die "unsafe Cargo target directory: $CARGO_TARGET_DIR"

printf '%s\n' "Building AgentOS Tauri Preview from $UI_DIR"
# Build only the local macOS application bundle. Distribution formats such as
# DMG are intentionally out of scope for this preview and can require
# signing/notarization or host-specific tooling.
(cd "$UI_DIR" && npm run tauri:build -- --bundles app)

swift_bundle_after="$(snapshot_swift_bundle)"
[[ "$swift_bundle_before" == "$swift_bundle_after" ]] || die "SwiftUI bundle changed during Tauri build: $SWIFT_APP"

BUNDLE_DIR="$TARGET_DIR/release/bundle"
[[ -d "$BUNDLE_DIR" ]] || die "Tauri did not create its bundle directory: $BUNDLE_DIR"

if [[ "$(uname -s)" == "Darwin" ]]; then
  PREVIEW_APP="$(find "$BUNDLE_DIR" -type d -name '*.app' -print -quit)"
  [[ -n "$PREVIEW_APP" ]] || die "Tauri build produced no macOS .app bundle under $BUNDLE_DIR"
  [[ "$PREVIEW_APP" != "$SWIFT_APP" ]] || die "Tauri output resolved to the SwiftUI bundle"
  printf 'TAURI_PREVIEW_APP=%s\n' "$PREVIEW_APP"
else
  printf 'TAURI_PREVIEW_BUNDLES=%s\n' "$BUNDLE_DIR"
  printf '%s\n' "macOS .app path not asserted on $(uname -s); run this on macOS for packaged-app acceptance."
fi

printf '%s\n' "SwiftUI bundle unchanged: $SWIFT_APP"
printf '%s\n' "Frontend output: $UI_DIR/dist"
printf '%s\n' "Tauri output: $BUNDLE_DIR"
