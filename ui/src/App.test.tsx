import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { App } from "./App"

describe("preview shell", () => {
  it("renders the local authority boundary and completes the shell smoke check", () => {
    render(<App />)

    expect(screen.getByRole("heading", { name: "Control centre" })).toBeInTheDocument()
    expect(screen.getByRole("status", { name: "Local preview" })).toBeInTheDocument()
    expect(screen.getByText(/no network, command, or production authority/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Run shell smoke check" }))

    expect(screen.getByRole("button", { name: "Shell smoke check passed" })).toBeInTheDocument()
  })
})
