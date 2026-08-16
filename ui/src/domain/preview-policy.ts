export const PREVIEW_SOURCE = "Local preview" as const
export const PREVIEW_AUTHORITY = "read_only" as const

export type PreviewSource = typeof PREVIEW_SOURCE
export type PreviewAuthority = typeof PREVIEW_AUTHORITY

export const DRAFT_TASK_SUMMARY = "Draft task — contract not yet frozen."
