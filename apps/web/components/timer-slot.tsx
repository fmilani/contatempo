"use client"

import {
  createContext,
  use,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import type { Entry, Label } from "@/lib/api"

// The running timer and what can be done to it, as the page on screen has them. The header shows
// it and acts on it through here, so there's one copy: stopping from the header updates the page's
// list at once, through the page's own optimistic writes, in the same order as its other changes.
export type TimerSource = {
  // Takes the running timer another page left, when this one comes back into view.
  adopt: (running: Entry | null) => void
  // Whether the page knows yet if a timer runs: until then the header offers neither Start nor Stop.
  ready: boolean
  running: Entry | null
  labels: Label[]
  start: (at?: string) => void
  stop: () => void
  setDetails: (id: string, description: string, labelIds: string[]) => void
  createLabel: (name: string) => Label
}

function createTimerSlot() {
  let owner: object | null = null
  let value: TimerSource | null = null
  let starter: ((at?: string) => void) | null = null
  // The running timer as the last page that knew it had it. It outlives the page, so the next
  // one starts with it rather than with a server copy that may be older.
  let known: { running: Entry | null } | null = null
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach((listener) => listener())
  return {
    get: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set(who: object, next: TimerSource) {
      owner = who
      value = next
      if (next.ready) known = { running: next.running }
      emit()
    },
    known: () => known,
    // Only the page that set it clears it: a page that's just been hidden mustn't clear the one
    // that's just been shown.
    clear(who: object) {
      if (owner !== who) return
      owner = null
      value = null
      emit()
    },
    // Starting as the header's Start does, so its description takes focus, but asked by a page,
    // like Track when the home page's play button opened it.
    listenStart(start: (at?: string) => void) {
      starter = start
      return () => {
        if (starter === start) starter = null
      }
    },
    requestStart(at?: string) {
      starter?.(at)
    },
  }
}

type TimerSlot = ReturnType<typeof createTimerSlot>

const SlotContext = createContext<TimerSlot | null>(null)

function TimerSlotProvider({ children }: { children: ReactNode }) {
  const [slot] = useState(createTimerSlot)
  return <SlotContext value={slot}>{children}</SlotContext>
}

function useTimerSlot() {
  return use(SlotContext)
}

// For the header: the timer of the page on screen, or null before one has said.
function useTimerSource() {
  const slot = use(SlotContext)
  return useSyncExternalStore(
    (listener) => slot?.subscribe(listener) ?? (() => {}),
    () => slot?.get() ?? null,
    () => null
  )
}

// For a page: hands the header its timer, kept current every render, and takes it back when the
// page goes, or is hidden, as Next does to the tab you left. Before paint, so the header doesn't
// flash its idle state over a running timer.
function usePublishTimer(source: TimerSource) {
  const slot = use(SlotContext)
  const [me] = useState(() => ({}))
  const latest = useRef(source)
  useLayoutEffect(() => {
    latest.current = source
  })
  // Shown, or shown again after being hidden: if another page changed the timer meanwhile, take
  // its version before handing this page's to the header, so the header doesn't flash an old one.
  useLayoutEffect(() => {
    const known = slot?.known()
    const mine = latest.current
    if (known && (known.running?.id !== mine.running?.id || known.running?.startedAt !== mine.running?.startedAt)) {
      mine.adopt(known.running)
    }
    return () => slot?.clear(me)
  }, [slot, me])
  useLayoutEffect(() => {
    slot?.set(me, source)
  })
}

// The running timer as the page shown before had it, for a page to start with, read once.
function useKnownRunning() {
  const slot = use(SlotContext)
  const [known] = useState(() => slot?.known() ?? undefined)
  return known
}

export { TimerSlotProvider, useKnownRunning, usePublishTimer, useTimerSlot, useTimerSource }
