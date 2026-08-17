export const PREVIEW_SOURCE = "Local preview" as const
export const PREVIEW_AUTHORITY = "read_only" as const

export type PreviewSource = typeof PREVIEW_SOURCE
export type PreviewAuthority = typeof PREVIEW_AUTHORITY

export type PreviewPolicyTone = "neutral" | "positive" | "attention"

export interface PreviewPolicy {
  readonly sourceLabel: string
  readonly authorityLabel: string
  readonly tone: PreviewPolicyTone
  readonly shellLabel: string
  readonly bannerCopy: string
}

/** Keep transport values out of JSX and fail closed if a repository evolves. */
export function previewSourceLabel(source: string): string {
  switch (source) {
    case PREVIEW_SOURCE:
      return "Local preview"
    default:
      return "Unrecognized preview source"
  }
}

export function previewAuthorityLabel(authority: string): string {
  switch (authority) {
    case PREVIEW_AUTHORITY:
      return "Read-only preview; no production authority"
    default:
      return "Authority boundary not established"
  }
}

export function previewPolicy(source: string, authority: string): PreviewPolicy {
  const knownSource = source === PREVIEW_SOURCE
  const knownAuthority = authority === PREVIEW_AUTHORITY

  if (knownSource && knownAuthority) {
    return {
      sourceLabel: "Local preview",
      authorityLabel: "Read-only preview; no production authority",
      tone: "positive",
      shellLabel: "Read-only control centre",
      bannerCopy: "Deterministic repository data; no network or production authority.",
    }
  }

  return {
    sourceLabel: previewSourceLabel(source),
    authorityLabel: "Authority boundary not established",
    tone: "attention",
    shellLabel: "Unverified preview boundary",
    bannerCopy: "Preview source and authority are not fully recognized; trust claims are withheld.",
  }
}

export const DRAFT_TASK_SUMMARY = "Draft task — contract not yet frozen."
