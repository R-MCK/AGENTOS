import { Circle, CircleHelp, Inbox as InboxIcon, ShieldCheck } from "lucide-react"

import { EmptyState, StatusPill, SurfaceCard } from "@/components/preview-components"
import type { ControlCentreSnapshot, InboxItem } from "@/domain/control-plane"
import { inboxItemKindLabel } from "@/domain/control-plane"
import { FeatureRoute } from "@/features/shared/FeatureRoute"
import { unresolvedInboxItems } from "@/features/inbox/inbox-model"

export function InboxView({ snapshot }: { snapshot: ControlCentreSnapshot }) {
  const openItems = unresolvedInboxItems(snapshot)

  return (
    <FeatureRoute title="Inbox" description="Human attention is explicit; this preview exposes no approval or mutation actions.">
      <div className="route-count"><InboxIcon size={17} aria-hidden="true" /><span>{openItems.length} open items</span></div>
      {openItems.length ? (
        <SurfaceCard className="inbox-list">{openItems.map((item) => <InboxRow key={item.id} item={item} />)}</SurfaceCard>
      ) : (
        <EmptyState title="Inbox is clear" detail="There are no unresolved preview items." />
      )}
    </FeatureRoute>
  )
}

export function InboxRow({ item }: { item: InboxItem }) {
  const Icon = item.kind === "approval" ? ShieldCheck : item.kind === "question" ? CircleHelp : Circle

  return (
    <article className="inbox-row">
      <div className="inbox-row-icon" aria-hidden="true"><Icon size={17} /></div>
      <div>
        <div className="inbox-row-heading"><h2>{item.title}</h2><StatusPill tone={item.kind === "blocker" ? "attention" : "info"}>{inboxItemKindLabel(item.kind)}</StatusPill></div>
        <p>{item.detail}</p>
        <small>{item.taskTitle}</small>
      </div>
    </article>
  )
}
