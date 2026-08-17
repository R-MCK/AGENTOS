#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
die() {
  printf 'error: %s\n' "$1" >&2
  exit 1
}
source "$SCRIPT_DIR/tauri_preview_path_safety.sh"

TEMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/agentos-tauri-path-safety.XXXXXX")"
trap 'rm -rf "$TEMP_ROOT"' EXIT
mkdir -p "$TEMP_ROOT/repo/ui/src-tauri" "$TEMP_ROOT/outside"

assert_refused_before_write() {
  local candidate="$1"
  local marker="$TEMP_ROOT/unsafe-write"
  if (tauri_preview_assert_safe_path "$candidate" "$TEMP_ROOT/repo/ui" "test output"); then
    touch "$marker"
    die "unsafe path was accepted: $candidate"
  fi
  [[ ! -e "$marker" ]] || die "unsafe command would have written before refusal: $candidate"
}

ln -s "$TEMP_ROOT/outside" "$TEMP_ROOT/repo/ui/dist"
assert_refused_before_write "$TEMP_ROOT/repo/ui/dist"
rm "$TEMP_ROOT/repo/ui/dist"

ln -s "$TEMP_ROOT/outside" "$TEMP_ROOT/repo/ui/src-tauri/target"
assert_refused_before_write "$TEMP_ROOT/repo/ui/src-tauri/target"

printf '%s\n' 'Path-safety regression passed: symlinked dist/target refused before writes.'
