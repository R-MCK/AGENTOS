import type { LucideIcon } from "lucide-react"
import { ClipboardList, Folder, Inbox, LayoutDashboard, Network, Server } from "lucide-react"

export type SectionID = "overview" | "work-map" | "inbox" | "tasks" | "runners" | "projects"

export interface SectionDefinition {
  readonly id: SectionID
  readonly title: string
  readonly group: "Work" | "System"
  readonly icon: LucideIcon
}

export const SECTIONS: readonly SectionDefinition[] = [
  { id: "overview", title: "Overview", group: "Work", icon: LayoutDashboard },
  { id: "work-map", title: "Work Map", group: "Work", icon: Network },
  { id: "inbox", title: "Inbox", group: "Work", icon: Inbox },
  { id: "tasks", title: "Tasks", group: "Work", icon: ClipboardList },
  { id: "runners", title: "Runners", group: "System", icon: Server },
  { id: "projects", title: "Projects", group: "System", icon: Folder },
]

export const SECTION_STORAGE_KEY = "agentos.preview.section"

export function sectionFromValue(value: string | null): SectionID {
  return SECTIONS.some((section) => section.id === value) ? (value as SectionID) : "overview"
}

export function sectionFromHash(hash: string): SectionID | null {
  const value = hash.replace(/^#\/?/, "")
  return value ? sectionFromValue(value) : null
}
