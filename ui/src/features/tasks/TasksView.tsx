import { useEffect, useRef, useState } from "react"
import { AlertTriangle, CheckCircle2, CircleHelp, FileCheck2, GitPullRequest, Plus, ShieldCheck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { EmptyState, StatusPill, SurfaceCard } from "@/components/preview-components"
import { deriveCounters, evidenceNeedsAttention, type ControlCentreSnapshot, type DraftTaskInput, type EvidenceResult, type TaskRecord } from "@/domain/control-plane"
import { DRAFT_TASK_SUMMARY } from "@/domain/preview-policy"
import { runStateLabel } from "@/domain/run-state"
import type { ControlCentreRepository } from "@/repositories/control-centre-repository"
import { FeatureRoute } from "@/features/shared/FeatureRoute"

type SnapshotChange = (snapshot: ControlCentreSnapshot) => void

export function TasksView({ snapshot, repository, onSnapshotChange }: { snapshot: ControlCentreSnapshot; repository: ControlCentreRepository; onSnapshotChange?: SnapshotChange }) {
  const [currentSnapshot, setCurrentSnapshot] = useState(snapshot)
  const [selectedTaskID, setSelectedTaskID] = useState(snapshot.tasks[0]?.id ?? null)
  const selectedTask = currentSnapshot.tasks.find((task) => task.id === selectedTaskID) ?? currentSnapshot.tasks[0]

  useEffect(() => {
    setCurrentSnapshot(snapshot)
    setSelectedTaskID((current) => snapshot.tasks.some((task) => task.id === current) ? current : snapshot.tasks[0]?.id ?? null)
  }, [snapshot])

  const handleDraftCreated = (draft: TaskRecord) => {
    const nextSnapshot = {
      ...currentSnapshot,
      tasks: [draft, ...currentSnapshot.tasks.filter((task) => task.id !== draft.id)],
      counters: deriveCounters([draft, ...currentSnapshot.tasks], currentSnapshot.inboxItems, currentSnapshot.runners),
    }
    setCurrentSnapshot(nextSnapshot)
    setSelectedTaskID(draft.id)
    onSnapshotChange?.(nextSnapshot)
  }

  return (
    <FeatureRoute title="Tasks" description="Follow bounded delivery runs, typed evidence, and the human decisions that remain outside this preview.">
      <div className="tasks-toolbar">
        <div>
          <p className="section-kicker">Local preview workspace</p>
          <p className="tasks-toolbar-copy">Drafts are in-memory and non-canonical.</p>
        </div>
        <DraftTaskDialog repository={repository} onCreated={handleDraftCreated} />
      </div>
      {selectedTask ? (
        <div className="tasks-layout">
          <SurfaceCard className="task-picker" role="region" aria-labelledby="task-list-heading">
            <div className="task-picker-header"><h2 id="task-list-heading">Task list</h2><span>{currentSnapshot.tasks.length}</span></div>
            <div className="task-picker-list" role="list">
              {currentSnapshot.tasks.map((task, index) => <div key={task.id} role="listitem"><TaskPickerItem task={task} index={index} selected={task.id === selectedTask.id} onSelect={() => setSelectedTaskID(task.id)} /></div>)}
            </div>
          </SurfaceCard>
          <TaskDetail task={selectedTask} />
        </div>
      ) : <EmptyState title="No tasks available" detail="The local repository has not recorded any preview tasks yet." />}
    </FeatureRoute>
  )
}

function TaskPickerItem({ task, index, selected, onSelect }: { task: TaskRecord; index: number; selected: boolean; onSelect: () => void }) {
  return (
    <button className="task-picker-item" type="button" aria-pressed={selected} onClick={onSelect}>
      <span className="task-picker-item-copy"><strong>{index + 1}. {task.title}</strong><small>{task.projectName}</small></span>
      <StatusPill tone={statusTone(task.runState)}>{runStateLabel(task.runState)}</StatusPill>
    </button>
  )
}

export function TaskDetail({ task }: { task: TaskRecord }) {
  const hasUnresolvedEvidence = task.evidence.some(evidenceNeedsAttention)
  return (
    <div className="task-detail" role="region" aria-labelledby="task-detail-heading">
      <SurfaceCard className="task-detail-card">
        <div className="task-detail-heading">
          <div><p className="section-kicker">{task.projectName}</p><h2 id="task-detail-heading">{task.title}</h2></div>
          <StatusPill tone={statusTone(task.runState)}>{runStateLabel(task.runState)}</StatusPill>
        </div>
        <p className="task-summary-detail">{task.summary}</p>
        {task.runState === "failed" ? <ReconciliationNotice tone="danger" title="Run failed" detail="Reconcile the failed evidence and choose the next step with human authority." /> : null}
        {task.runState === "awaiting_input" ? <ReconciliationNotice tone="attention" title="Awaiting input" detail="Provide canonical context before this run can continue." /> : null}
        {hasUnresolvedEvidence && task.runState !== "failed" && task.runState !== "awaiting_input" ? <ReconciliationNotice tone="attention" title="Evidence needs attention" detail="Resolve FAIL or UNKNOWN evidence before treating this task as complete." /> : null}
        <section className="task-detail-section" aria-labelledby="success-criteria-heading">
          <div className="detail-section-heading"><h3 id="success-criteria-heading">Success criteria</h3><FileCheck2 size={17} aria-hidden="true" /></div>
          {task.definitionOfDone.length ? <ul className="criteria-list">{task.definitionOfDone.map((criterion) => <li key={criterion}><CheckCircle2 size={15} aria-hidden="true" /><span>{criterion}</span></li>)}</ul> : <p className="detail-muted">No success criteria recorded.</p>}
        </section>
        <section className="task-detail-section" aria-labelledby="evidence-heading">
          <div className="detail-section-heading"><h3 id="evidence-heading">Evidence</h3><span className="detail-count">{task.evidence.length}</span></div>
          {task.evidence.length ? <div className="evidence-list">{task.evidence.map((record) => <EvidenceRow key={record.id} result={record.result} name={record.name} source={record.source} summary={record.summary} />)}</div> : <p className="detail-muted">No typed evidence has been recorded yet.</p>}
        </section>
        <section className="task-detail-section" aria-labelledby="handoff-heading">
          <div className="detail-section-heading"><h3 id="handoff-heading">PR handoff</h3><GitPullRequest size={17} aria-hidden="true" /></div>
          {task.pullRequestNumber ? <div className="handoff-card"><strong>PR #{task.pullRequestNumber} handoff</strong><p>Review the pull request and record the decision outside this preview. AgentOS will not merge it.</p></div> : <p className="detail-muted">No pull request handoff has been recorded for this task.</p>}
        </section>
      </SurfaceCard>
      <SurfaceCard className="human-gate-card">
        <ShieldCheck size={18} aria-hidden="true" />
        <div><strong>Human-only authority boundary</strong><p>Merge, deploy, provider changes, and production activation require explicit human authority. This preview cannot approve, merge, deploy, or activate production.</p></div>
      </SurfaceCard>
    </div>
  )
}

function ReconciliationNotice({ tone, title, detail }: { tone: "danger" | "attention"; title: string; detail: string }) {
  return <div className={`reconciliation-notice reconciliation-${tone}`} role="note"><AlertTriangle size={17} aria-hidden="true" /><div><strong>{title}</strong><p>{detail}</p></div></div>
}

function EvidenceRow({ result, name, source, summary }: { result: EvidenceResult; name: string; source: string; summary: string }) {
  const Icon = result === "PASS" ? CheckCircle2 : result === "FAIL" ? AlertTriangle : CircleHelp
  return <article className={`evidence-row evidence-${result.toLowerCase()}`}><Icon size={17} aria-label={result} /><div><div className="evidence-heading"><strong>{name}</strong><StatusPill tone={result === "PASS" ? "positive" : result === "FAIL" ? "danger" : "attention"}>{result}</StatusPill></div><p>{summary}</p><small>Source: {source}</small></div></article>
}

function statusTone(state: TaskRecord["runState"]): "neutral" | "positive" | "attention" | "danger" | "info" {
  if (state === "ready_for_human" || state === "awaiting_input") return "attention"
  if (state === "failed") return "danger"
  if (["running", "validating", "publishing_pr", "admitted", "queued", "remediating"].includes(state)) return "info"
  if (state === "closed") return "positive"
  return "neutral"
}

function DraftTaskDialog({ repository, onCreated }: { repository: ControlCentreRepository; onCreated: (task: TaskRecord) => void }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState("")
  const [projectName, setProjectName] = useState("")
  const [definitionOfDone, setDefinitionOfDone] = useState("")
  const [error, setError] = useState<string | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) { setError(null); setTimeout(() => titleRef.current?.focus(), 0) }
  }, [open])

  const reset = () => { setTitle(""); setProjectName(""); setDefinitionOfDone(""); setError(null) }
  const close = () => { setOpen(false); reset() }
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextTitle = title.trim()
    const nextProject = projectName.trim()
    if (!nextTitle || !nextProject) { setError(!nextTitle ? "Outcome or task title is required" : "Project is required"); return }
    try {
      const input: DraftTaskInput = { title, projectName, definitionOfDone }
      const draft = await repository.createLocalDraft(input)
      onCreated(draft)
      close()
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to create local draft") }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => nextOpen ? setOpen(true) : close()}>
      <DialogTrigger render={<Button type="button" size="sm" />}><Plus data-icon="inline-start" />New local draft</DialogTrigger>
      <DialogPortal><DialogOverlay /><DialogContent initialFocus={titleRef} aria-describedby="local-draft-description"><DialogTitle>New local preview draft</DialogTitle><DialogDescription id="local-draft-description">Create an in-memory task for layout review. This is non-canonical local preview data and does not call a network or Tauri command.</DialogDescription>
        <form className="draft-form" noValidate onSubmit={submit}>
          <FieldGroup>
            <Field data-invalid={error?.includes("title") || undefined}><FieldLabel htmlFor="draft-title">Outcome or task title</FieldLabel><Input ref={titleRef} id="draft-title" name="title" value={title} onChange={(event) => setTitle(event.target.value)} required aria-required="true" aria-invalid={error?.includes("title") || undefined} aria-describedby={error?.includes("title") ? "draft-title-error" : undefined} autoComplete="off" />{error?.includes("title") ? <FieldError id="draft-title-error">{error}</FieldError> : null}</Field>
            <Field data-invalid={error === "Project is required" || undefined}><FieldLabel htmlFor="draft-project">Project</FieldLabel><Input id="draft-project" name="project" value={projectName} onChange={(event) => setProjectName(event.target.value)} required aria-required="true" aria-invalid={error === "Project is required" || undefined} aria-describedby={error === "Project is required" ? "draft-project-error" : undefined} autoComplete="off" />{error === "Project is required" ? <FieldError id="draft-project-error">{error}</FieldError> : null}</Field>
            <Field><FieldLabel htmlFor="draft-definition">Definition of done</FieldLabel><Textarea id="draft-definition" name="definition" value={definitionOfDone} onChange={(event) => setDefinitionOfDone(event.target.value)} placeholder="One criterion per line" rows={5} /><FieldDescription>Blank lines are removed and each remaining line is trimmed in the local repository.</FieldDescription></Field>
          </FieldGroup>
          {error && !error.includes("title") && error !== "Project is required" ? <FieldError id="draft-form-error">{error}</FieldError> : null}
          <div className="dialog-actions"><DialogClose render={<Button type="button" variant="ghost" />} onClick={reset}>Cancel</DialogClose><Button type="submit">Create local draft</Button></div>
        </form>
      </DialogContent></DialogPortal>
    </Dialog>
  )
}

export { DRAFT_TASK_SUMMARY }
