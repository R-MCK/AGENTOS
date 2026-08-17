import type { ReactNode } from "react"
import { Circle, Database, ShieldCheck } from "lucide-react"
import { Card } from "@/components/ui/card"
import type { ControlPlaneSnapshot } from "@/domain/control-plane"
import { controlPlanePolicy } from "@/domain/preview-policy"
import { cn } from "@/lib/utils"

export function StatusPill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "positive" | "attention" | "danger" | "info" }) { return <span className={cn("status-pill", `status-pill-${tone}`)} role="status" aria-label={typeof children === "string" ? children : undefined}>{children}</span> }
export function SurfaceCard({ children, className, ...props }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) { return <Card className={cn("surface-card", className)} {...props}>{children}</Card> }
export function EmptyState({ title, detail }: { title: string; detail: string }) { return <SurfaceCard className="empty-state"><Circle size={22} aria-hidden="true" /><h2>{title}</h2><p>{detail}</p></SurfaceCard> }
export function MetricCard({ title, value, detail, icon }: { title: string; value: string; detail: string; icon: ReactNode }) { return <SurfaceCard className="metric-card"><div className="metric-icon metric-icon-info" aria-hidden="true">{icon}</div><div><p className="metric-title">{title}</p><p className="metric-value">{value}</p><p className="metric-detail">{detail}</p></div></SurfaceCard> }
export function ControlPlaneBanner({ snapshot }: { snapshot: ControlPlaneSnapshot }) { const policy = controlPlanePolicy(snapshot); return <div className="preview-banner" role="note"><span className="preview-banner-mark" aria-hidden="true"><Database size={15} /></span><div><strong>{policy.sourceLabel}</strong><span>{policy.bannerCopy}</span></div></div> }
export function AuthorityBoundary({ snapshot }: { snapshot: ControlPlaneSnapshot }) { const policy = controlPlanePolicy(snapshot); return <footer className="authority-footer"><span>{policy.sourceLabel}</span><span className="authority-copy"><ShieldCheck size={14} aria-hidden="true" />{policy.authorityLabel}</span></footer> }
