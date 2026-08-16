import { useState } from "react"

import { Button } from "@/components/ui/button"

import "./App.css"

export function App() {
  const [isChecked, setIsChecked] = useState(false)

  return (
    <main className="preview-shell">
      <header className="preview-header">
        <div>
          <p className="preview-kicker">AgentOS</p>
          <h1>Control centre</h1>
        </div>
        <span className="preview-status" role="status" aria-label="Local preview">
          Local preview
        </span>
      </header>

      <section className="preview-card" aria-labelledby="preview-title">
        <div className="preview-card-copy">
          <p className="preview-eyebrow">Tauri foundation</p>
          <h2 id="preview-title">The preview shell is ready.</h2>
          <p>
            This isolated surface is bundled locally and has no network, command,
            or production authority.
          </p>
        </div>
        <Button type="button" onClick={() => setIsChecked(true)}>
          {isChecked ? "Shell smoke check passed" : "Run shell smoke check"}
        </Button>
      </section>

      <footer className="preview-footer">
        <span>AgentOS Tauri Preview</span>
        <span aria-label="Authority boundary">Read-only foundation</span>
      </footer>
    </main>
  )
}

export default App
