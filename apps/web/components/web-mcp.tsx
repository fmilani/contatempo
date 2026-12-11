"use client"

import { confirm } from "@ui-sdk/react/alert-dialog"
import { createAgent, registerTools } from "@ui-sdk/react/agent"
import { useEffect } from "react"
import { registerAppTools } from "@/lib/agent-tools"
import type { Api } from "@/lib/api"
import type { TrackerStore } from "@/lib/tracker-store"

// The page's controls for an agent: what's on screen and what each can do. One for the app, made
// in the browser only, since it reads the page.
let pageAgent: ReturnType<typeof createAgent> | null = null

// What a browser's built-in agent can use, through WebMCP, in a browser that has it, like
// ChatGPT's: ui-sdk's page tools (snapshot, query and act), which work the screen as a person
// would, and contatempo's own: the running timer, a summary of any days, and starting and
// stopping the timer. Anything marked as needing a person, like deleting an entry, asks first.
// Elsewhere it does nothing.
function WebMcp({ api, store }: { api: Api; store: TrackerStore }) {
  useEffect(() => {
    if (!("modelContext" in document)) return
    pageAgent ??= createAgent({
      allow: (step) =>
        step.confirm
          ? confirm({
              title: "Let the assistant do this?",
              description: `${step.confirm}. The assistant in your browser asked for it.`,
              confirmLabel: "Allow",
              cancelLabel: "Don't allow",
            })
          : true,
    })
    // The bridge above already asks for what needs a person, so this lets every step through.
    const unregisterPage = registerTools(pageAgent, { allow: () => true })
    const unregisterApp = registerAppTools({
      api,
      running: () => store.get().running,
      labels: () => store.get().labels,
      timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
      known: () => store.get().known,
      start: (details) => store.start(undefined, details),
      stop: () => store.stop(),
      createLabel: (name) => store.createLabel(name),
    })
    return () => {
      unregisterPage()
      unregisterApp()
    }
  }, [api, store])
  return null
}

export { WebMcp }
