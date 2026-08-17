import type { ReactNode } from "react"

import { AlertTriangle, ArrowRight, CheckCircle2, Circle, Database, ShieldCheck } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { EvidenceResult, InboxItem, TaskRecord } from "@/domain/control-plane"
import { previewPolicy } from "@/domain/preview-policy"
import { runStateLabel } from "@/domain/run-state"
import { cn } from "@/lib/utils"

export function PreviewBanner({ source, authority }: { source: string; authority: string }) {
  const policy = previewPolicy(source, authority)
  return (
    <div className="preview-banner" role="note">
      <span className="preview-banner-mark" aria-hidden="true"><Database size={15} /></span>
      <div>
        <strong>{policy.sourceLabel}</strong>
        <span>{policy.bannerCopy}</span>
      </div>
    </div>
  )
}

export function StatusPill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "positive" | "attention" | "danger" | "info" }) {
  return <span className={cn("status-pill", `status-pill-${tone}`)} role="status" aria-label={typeof children === "string" ? children : undefined}>{children}</span>
}

export function SurfaceCard({ children, className, ...props }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return <Card className={cn("surface-card", className)} {...props}>{children}</Card>
}

export function MetricCard({ title, value, detail, icon, tone = "info" }: { title: string; value: string; detail: string; icon: ReactNode; tone?: string }) {
  return (
    <SurfaceCard className="metric-card">
      <div className={cn("metric-icon", `metric-icon-${tone}`)} aria-hidden="true">{icon}</div>
      <div>
        <p className="metric-title">{title}</p>
        <p className="metric-value">{value}</p>
        <p className="metric-detail">{detail}</p>
      </div>
    </SurfaceCard>
  )
}

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <SurfaceCard className="empty-state"><Circle size={22} aria-hidden="true" /><h2>{title}</h2><p>{detail}</p></SurfaceCard>
}

export function AuthorityBoundary({ source, authority }: { source: string; authority: string }) {
  const policy = previewPolicy(source, authority)
  return (
    <footer className="authority-footer">
      <span>AgentOS Tauri Preview</span>
      <span className={cn("authority-copy", `status-pill-${policy.tone}`)}><ShieldCheck size={14} aria-hidden="true" />{policy.authorityLabel}</span>
    </footer>
  )
}

export function WorkMapDeferredNotice() {
  return (
    <SurfaceCard className="deferred-notice">
      <div className="deferred-icon" aria-hidden="true"><NetworkMark /></div>
      <p className="section-kicker">Deferred destination</p>
      <h2>Work Map preview deferred</h2>
      <p>The interactive Work Map remains in the native preview while its versioned projection contract is defined. The native preview remains the reference for this surface.</p>
      <StatusPill tone="neutral">No graph rendered</StatusPill>
    </SurfaceCard>
  )
}

function NetworkMark() {
  return <span className="network-mark"><span /><span /><span /></span>
}

export function AttentionCard({ item, onReview }: { item: InboxItem; onReview: () => void }) {
  return (
    <SurfaceCard className="attention-card">
      <div className="attention-icon" aria-hidden="true"><AlertTriangle size={20} /></div>
      <div className="attention-copy"><p className="section-kicker">Needs your attention</p><h2>{item.title}</h2><p>{item.detail}</p><small>{item.taskTitle}</small></div>
      <button className="text-button" type="button" onClick={onReview}>Review Inbox <ArrowRight size={15} aria-hidden="true" /></button>
    </SurfaceCard>
  )
}

export function TaskSummary({ task, onSelect }: { task: TaskRecord; onSelect?: () => void }) {
  const runStateText = runStateLabel(task.runState)
  const statusTone = task.runState === "ready_for_human" ? "attention" : task.runState === "failed" ? "danger" : task.runState === "running" ? "info" : "neutral"
  const content = <><span className="task-dot" aria-hidden="true" /><span className="task-summary-copy"><strong>{task.title}</strong><small>{task.projectName}</small></span><StatusPill tone={statusTone}>{runStateText}</StatusPill></>
  return onSelect ? <button className="task-summary task-summary-button" type="button" onClick={onSelect}>{content}</button> : <div className="task-summary">{content}</div>
}

export function EvidenceIcon({ result }: { result: EvidenceResult }) {
  return result === "PASS" ? <CheckCircle2 className="evidence-pass" size={16} aria-label="Pass" /> : <AlertTriangle className={result === "FAIL" ? "evidence-fail" : "evidence-unknown"} size={16} aria-label={result === "FAIL" ? "Fail" : "Unknown"} />
}

export { CardContent, CardDescription, CardHeader, CardTitle }
