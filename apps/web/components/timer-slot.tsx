"use client"

import { createContext, use, useState, useSyncExternalStore, type ReactNode } from "react"
import type { Api } from "@/lib/api"
import { createTrackerStore, type TimerState, type TrackerStore } from "@/lib/tracker-store"

const StoreContext = createContext<TrackerStore | null>(null)

// The app's tracker store, made once in the layout, so it outlives the pages beneath it.
function TrackerProvider({ api, children }: { api?: Api; children: ReactNode }) {
  const [store] = useState(() => createTrackerStore(api))
  return <StoreContext value={store}>{children}</StoreContext>
}

const noStore = createTrackerStore()

// The layout's store, or, for a page rendered on its own like in a test, one of its own.
function useTrackerStore(): TrackerStore {
  const context = use(StoreContext)
  const [own] = useState(() => (context ? null : createTrackerStore()))
  return context ?? own ?? noStore
}

const none = () => () => {}
const nothing = () => null

// The labels and the running timer, as the store has them now. Null on the server, which renders
// the header without them.
function useTimerState(): TimerState | null {
  const store = use(StoreContext)
  return useSyncExternalStore(store?.subscribe ?? none, store?.get ?? nothing, nothing)
}

export { TrackerProvider, useTimerState, useTrackerStore }
