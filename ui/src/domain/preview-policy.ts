export const PREVIEW_SOURCE = "Local preview" as const
export const PREVIEW_AUTHORITY = "read_only" as const

export type PreviewSource = typeof PREVIEW_SOURCE
export type PreviewAuthority = typeof PREVIEW_AUTHORITY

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

export const DRAFT_TASK_SUMMARY = "Draft task — contract not yet frozen."
