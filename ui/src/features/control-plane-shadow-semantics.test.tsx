import { cleanup, render, screen } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { App } from "@/App"
import { createShadowControlPlaneFixture } from "@/data/control-plane-fixtures"
import { FixtureControlPlaneRepository } from "@/repositories/fixture-control-plane-repository"

afterEach(cleanup)
beforeEach(() => {
  window.localStorage.clear()
  window.history.replaceState(null, "", "/")
})

async function renderShadowShell(incomplete = false) {
  const user = userEvent.setup()
  const repository = incomplete ? new FixtureControlPlaneRepository("factory_shadow", {
    snapshot: () => ({ ...createShadowControlPlaneFixture(), freshness: { ...createShadowControlPlaneFixture().freshness, complete: false, reason: "poll_incomplete" } }),
    events: after => ({ schema: "agentos.control-plane.events", version: 1, events: [], after, nextAfter: after, hasMore: false, gapDetected: false, reconnectRequired: false }),
  }) : new FixtureControlPlaneRepository("factory_shadow")
  render(<App repository={repository} />)
  await screen.findByRole("heading", { name: "Control centre" })
  return user
}

describe("factory-shadow control-plane semantics", () => {
  it("shows only shadow stages and withholds unobserved operational claims", async () => {
    await renderShadowShell()

    expect(screen.getByText("Shadow candidate")).toBeInTheDocument()
    expect(screen.getByText(/runner state is not observed/i)).toBeInTheDocument()
    expect(screen.queryByText(/running|ready for human|online runner/i)).not.toBeInTheDocument()
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThanOrEqual(3)
  })

  it("makes incomplete poll freshness prominent and keeps the inbox to unresolved shadow blockers", async () => {
    const user = await renderShadowShell(true)

    expect(screen.getAllByText(/source poll is incomplete/i).length).toBeGreaterThan(0)
    await user.click(screen.getByRole("button", { name: /^Inbox/ }))
    expect(await screen.findByRole("heading", { name: "Inbox" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "No unresolved shadow blockers" })).toBeInTheDocument()
    expect(screen.queryByText(/^Approval$/i)).not.toBeInTheDocument()
  })

  it("withholds unavailable project metadata and every creation or mutation control", async () => {
    const user = await renderShadowShell()

    await user.click(screen.getByRole("button", { name: /^Projects/ }))
    expect(await screen.findByRole("heading", { name: "Projects" })).toBeInTheDocument()
    expect(screen.getByText("Default branch: Unknown")).toBeInTheDocument()
    expect(screen.getByText("Required gates: Unknown")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /new task|draft|create|approve|resolve|dismiss/i })).not.toBeInTheDocument()
  })
})
