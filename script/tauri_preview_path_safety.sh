#!/usr/bin/env bash

# Shared fail-closed path checks for the isolated Tauri preview. The caller
# must provide a `die` function that accepts one human-readable message.

tauri_preview_assert_safe_path() {
  local path="$1"
  local allowed_root="$2"
  local label="$3"

  [[ "$path" == "$allowed_root" || "$path" == "$allowed_root/"* ]] || die "$label is outside the allowed subtree: $path"
  [[ -d "$allowed_root" && ! -L "$allowed_root" ]] || die "allowed root is missing or symlinked: $allowed_root"

  # Walk existing lexical components so a symlink is rejected even when the
  # final output directory does not exist yet.
  local current="$allowed_root"
  local suffix="${path#"$allowed_root"}"
  local component
  while [[ -n "$suffix" ]]; do
    suffix="${suffix#/}"
    [[ -n "$suffix" ]] || break
    component="${suffix%%/*}"
    current="$current/$component"
    [[ ! -L "$current" ]] || die "$label contains a symlinked path component: $current"
    [[ -e "$current" ]] || break
    suffix="${suffix#"$component"}"
  done

  # Resolve the nearest existing parent without creating any output. A path
  # that resolves beyond the allowed real subtree is unsafe even if it is not
  # itself a symlink.
  local probe="$path"
  while [[ ! -e "$probe" && ! -L "$probe" ]]; do
    [[ "$probe" != "/" ]] || die "$label has no existing parent: $path"
    probe="$(dirname "$probe")"
  done
  [[ ! -L "$probe" ]] || die "$label resolves through a symlink: $probe"

  local resolved_root resolved_probe
  resolved_root="$(cd -P "$allowed_root" && pwd)" || die "cannot resolve allowed root: $allowed_root"
  resolved_probe="$(cd -P "$probe" && pwd)" || die "cannot resolve $label parent: $probe"
  case "$resolved_probe" in
    "$resolved_root"|"$resolved_root"/*) ;;
    *) die "$label resolves outside the allowed subtree: $resolved_probe" ;;
  esac
}
