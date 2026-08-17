import type { ReactNode } from "react"
import { Circle, Database, ShieldCheck } from "lucide-react"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import type { ControlPlaneSnapshot } from "@/domain/control-plane"
import { controlPlanePolicy } from "@/domain/preview-policy"
import { cn } from "@/lib/utils"
import type { ControlPlaneSessionState } from "@/repositories/control-plane-session"

export function StatusPill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "positive" | "attention" | "danger" | "info" }) { return <Badge className={cn("status-pill", `status-pill-${tone}`)} variant={tone === "danger" ? "destructive" : tone === "neutral" ? "outline" : "secondary"} role="status" aria-label={typeof children === "string" ? children : undefined}>{children}</Badge> }
export function SurfaceCard({ children, className, ...props }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) { return <Card className={cn("surface-card", className)} {...props}>{children}</Card> }
export function EmptyState({ title, detail }: { title: string; detail: string }) { return <SurfaceCard className="empty-state"><Circle size={22} aria-hidden="true" /><h2>{title}</h2><p>{detail}</p></SurfaceCard> }
export function MetricCard({ title, value, detail, icon }: { title: string; value: string; detail: string; icon: ReactNode }) { return <SurfaceCard className="metric-card"><div className="metric-icon metric-icon-info" aria-hidden="true">{icon}</div><div><p className="metric-title">{title}</p><p className="metric-value">{value}</p><p className="metric-detail">{detail}</p></div></SurfaceCard> }
export function ControlPlaneBanner({ snapshot, sessionState, onRetry }: { snapshot: ControlPlaneSnapshot; sessionState: ControlPlaneSessionState; onRetry: () => void }) {
  const policy = controlPlanePolicy(snapshot)
  const recovery = sessionState.status === "reconciling"
    ? { role: "status" as const, title: "Refreshing last confirmed snapshot", detail: sessionState.reconnectRequired ? "The current repository state needs a new confirmed snapshot. The last confirmed snapshot remains visible." : "The last confirmed snapshot remains visible while the repository fixture refreshes." }
    : sessionState.status === "stale"
      ? { role: "alert" as const, title: "Last confirmed snapshot retained", detail: sessionState.reconnectRequired ? "The current repository state is unavailable or stale. The last confirmed snapshot remains visible until a refresh succeeds." : "The last confirmed snapshot remains visible while the repository fixture is unavailable." }
      : null
  return <Alert className="preview-banner" role="note"><Database className="preview-banner-mark" aria-hidden="true" /><AlertTitle>{policy.sourceLabel}</AlertTitle><AlertDescription>{recovery ? recovery.detail : policy.bannerCopy}{recovery ? <div className="control-plane-recovery" role={recovery.role} aria-label={recovery.title}><strong>{recovery.title}</strong><span>{recovery.detail}</span></div> : null}</AlertDescription><AlertAction><Button type="button" variant="ghost" size="sm" onClick={onRetry}>Retry refresh</Button></AlertAction></Alert>
}
export function AuthorityBoundary({ snapshot }: { snapshot: ControlPlaneSnapshot }) { const policy = controlPlanePolicy(snapshot); return <footer className="authority-footer"><span>{policy.sourceLabel}</span><span className="authority-copy"><ShieldCheck size={14} aria-hidden="true" />{policy.authorityLabel}</span></footer> }
