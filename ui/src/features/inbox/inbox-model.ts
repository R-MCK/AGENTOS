import type { ControlCentreSnapshot, InboxItem } from "@/domain/control-plane"

export function unresolvedInboxItems(snapshot: ControlCentreSnapshot): readonly InboxItem[] {
  return snapshot.inboxItems.filter((item) => !item.isResolved)
}
