"use client"

import { Button } from "@ui-sdk/react/button"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover"
import { useShortcut, useShortcutHint } from "@ui-sdk/react/shortcuts"
import Link from "next/link"
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react"
import type { Entry, Label } from "@/lib/api"
import { labelIdsIn, normalizeDescription, readableDescription } from "@/lib/description"
import { durationOf, formatClock } from "@/lib/time"
import { DescriptionInput, DescriptionText } from "./description-input"
import { PlayIcon, StopIcon } from "./icons"
import type { TrackerStore } from "@/lib/tracker-store"
import { useTimerState, useTrackerStore } from "./timer-slot"

const SAVE_DELAY = 400

// The same screens ui-sdk shows a sheet on: a small touch screen. There the header's pill is too
// narrow to type in, so it opens a sheet; anywhere else the description is edited in the header.
const PHONE = "(max-width: 640px) and (pointer: coarse)"

function usePhone() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(PHONE)
      query.addEventListener?.("change", onChange)
      return () => query.removeEventListener?.("change", onChange)
    },
    () => window.matchMedia(PHONE).matches,
    () => false
  )
}

// useShortcutHint wraps the keys in invisible direction marks, which show as boxes in a title.
const plain = (text: string) => text.replace(/[\u2066-\u2069]/g, "")

function Elapsed({ entry, className }: { entry: Entry; className?: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [])
  return (
    <span role="timer" aria-label="Elapsed time" className={className}>
      {formatClock(durationOf(entry, now))}
    </span>
  )
}

// The running timer's description. It saves on its own once typing pauses or the field loses
// focus, with the labels typed into it with #. Stop sends what was just typed first, through
// `flushRef`, and so does the field going away, like the sheet closing.
function RunningDescription({
  entry,
  labels,
  setDetails,
  createLabel,
  flushRef,
  autoFocus,
  boxed,
  onDone,
}: {
  entry: Entry
  labels: Label[]
  setDetails: TrackerStore["setDetails"]
  createLabel: TrackerStore["createLabel"]
  flushRef: RefObject<(() => void) | null>
  autoFocus: boolean
  boxed?: boolean
  // Enter or Escape: done typing.
  onDone?: () => void
}) {
  const latest = useRef(entry.description)
  const saved = useRef(entry.description)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const editorRef = useRef<HTMLDivElement>(null)
  // The labels as of the latest render, including one just created from the menu.
  const latestLabels = useRef(labels)
  useEffect(() => {
    latestLabels.current = labels
  })

  // Once per timer: Next keeps the app's pages mounted and hidden, and runs this again when they're
  // shown, which would pull the caret back into the description on every return to the app.
  const focused = useRef(false)
  useEffect(() => {
    if (!autoFocus || focused.current) return
    focused.current = true
    editorRef.current?.focus({ preventScroll: true })
  }, [autoFocus])

  function save() {
    clearTimeout(timer.current)
    const next = normalizeDescription(latest.current)
    if (next === saved.current) return
    saved.current = next
    setDetails(entry.id, next, labelIdsIn(next, latestLabels.current))
  }

  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })
  useEffect(() => {
    flushRef.current = () => saveRef.current()
    return () => {
      saveRef.current()
      flushRef.current = null
    }
  }, [flushRef])

  return (
    <DescriptionInput
      editorRef={editorRef}
      className={`description-editor ${boxed ? "description-editor-boxed" : "header-description"}`}
      aria-label="What are you working on?"
      placeholder="What are you working on? Type # for labels"
      defaultValue={entry.description}
      labels={labels}
      onCreateLabel={createLabel}
      onValueChange={(value) => {
        latest.current = value
        clearTimeout(timer.current)
        timer.current = setTimeout(save, SAVE_DELAY)
      }}
      // Done typing: leave the field, which saves it, so S stops the timer.
      onSubmit={() => (onDone ? onDone() : editorRef.current?.blur())}
      onEscape={() => (onDone ? onDone() : editorRef.current?.blur())}
      onBlur={save}
    />
  )
}

// The timer, in the header of every page. Idle, the app's name and Start. Running, the name gives
// way to the timer: a live dot, the time, the description and Stop. On a computer the description
// is typed in the header itself; on a phone the timer opens a sheet to edit it. S starts and stops
// it from anywhere. It acts on the app's store, so the page's list follows at once.
function HeaderTimer() {
  const timer = useTimerState()
  const store = useTrackerStore()
  const phone = usePhone()
  const flushRef = useRef<(() => void) | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  // A timer started here takes focus, in the header or the sheet; one that was already running
  // when the page loaded doesn't.
  const [startedHere, setStartedHere] = useState<string | null>(null)
  const [pendingStart, setPendingStart] = useState(false)
  const running = timer?.known ? timer.running : null
  // On a phone, Start opens the sheet once the timer's pill is on the page: a popover that mounts
  // already open counts as rendered open, which moves no focus, and the description should take it.
  const [openSheetFor, setOpenSheetFor] = useState<string | null>(null)
  // Whether the sheet opening now is the one Start opened, which focuses the description.
  const [sheetFromStart, setSheetFromStart] = useState(false)
  if (pendingStart && running) {
    setPendingStart(false)
    setStartedHere(running.id)
    if (phone) setOpenSheetFor(running.id)
  }
  useEffect(() => {
    if (!openSheetFor) return
    const frame = requestAnimationFrame(() => {
      setSheetFromStart(true)
      setSheetOpen(true)
      setOpenSheetFor(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [openSheetFor])
  if (sheetOpen && !running) {
    setSheetOpen(false)
    setSheetFromStart(false)
  }

  // However it closes, the next open is a tap on the timer, not Start.
  function closeSheet() {
    setSheetOpen(false)
    setSheetFromStart(false)
  }

  // Read from the store rather than this render: a page asking to start, like Track opened from
  // the play button, can ask in the same moment the store learns whether a timer runs.
  function start(at?: string) {
    const current = store.get()
    if (!current.known || current.running) return
    setPendingStart(true)
    store.start(at)
  }

  function stop() {
    if (!store.get().running) return
    flushRef.current?.()
    store.stop()
  }

  // A page asking for a timer, like Track when the home page's play button opened it, starts it
  // here, so it takes focus the same way.
  const startRef = useRef(start)
  useEffect(() => {
    startRef.current = start
  })
  // Before paint, as the page's ask is: coming from the home page the header mounts with the page,
  // and listening only after paint would show the list without the new timer's row for a frame.
  useLayoutEffect(() => store.listenStart((at) => startRef.current(at)), [store])

  useShortcut("s", () => (running ? stop() : start()), {
    description: "Start or stop the timer",
    when: () => store.get().known,
  })
  const hint = useShortcutHint("s")
  const keys = plain(hint.text)

  const brand = (
    <Link href="/" className="header-brand">
      contatempo
    </Link>
  )

  if (!timer?.known) return <div className="header-timer-slot">{brand}</div>

  if (!running) {
    return (
      <div className="header-timer-slot">
        {brand}
        <Button
          data-variant="solid"
          className="header-start"
          aria-label="Start timer"
          aria-keyshortcuts={hint.ariaKeyshortcuts}
          title={`Start (${keys})`}
          onClick={() => start()}
        >
          <PlayIcon />
          <span aria-hidden="true">Start</span>
        </Button>
      </div>
    )
  }

  const stopButton = (
    <Button
      data-variant="solid"
      className="header-stop"
      aria-label="Stop timer"
      aria-keyshortcuts={hint.ariaKeyshortcuts}
      title={`Stop (${keys})`}
      onClick={stop}
    >
      <StopIcon />
    </Button>
  )
  const byId = new Map(timer.labels.map((label) => [label.id, label]))

  if (!phone) {
    return (
      <div className="header-timer-slot">
        <section aria-label="Timer" className="header-timer">
          <span aria-hidden="true" className="live-dot" />
          <Elapsed entry={running} className="header-clock" />
          <div className="header-description-field">
            <RunningDescription
              key={running.id}
              entry={running}
              labels={timer.labels}
              setDetails={store.setDetails}
              createLabel={store.createLabel}
              flushRef={flushRef}
              autoFocus={running.id === startedHere}
            />
          </div>
          {stopButton}
        </section>
      </div>
    )
  }

  const description = readableDescription(running.description, byId).trim()
  return (
    <div className="header-timer-slot">
      <Popover open={sheetOpen} onOpenChange={(open) => (open ? setSheetOpen(true) : closeSheet())} presentation="auto">
        <section aria-label="Timer" className="header-timer">
          <PopoverTrigger
            className="header-timer-open"
            aria-label={`Edit timer${description ? `: ${description}` : ""}`}
          >
            <span aria-hidden="true" className="live-dot" />
            <Elapsed entry={running} className="header-clock" />
            <span className="header-timer-text" aria-hidden="true">
              {running.description.trim() ? (
                <DescriptionText description={running.description} labels={byId} />
              ) : (
                <span className="text-(--ui-muted-foreground)">No description</span>
              )}
            </span>
          </PopoverTrigger>
          {stopButton}
        </section>
        {/* Opened by Start, the description takes focus, so typing goes in at once; opened by a
            tap on the timer, the sheet itself does, so no keyboard covers it until asked. */}
        <PopoverContent
          className="timer-sheet"
          initialFocus={sheetFromStart ? '[data-slot="token-input-editor"]' : "content"}
        >
          <PopoverTitle className="timer-sheet-clock">
            <span aria-hidden="true" className="live-dot" />
            <Elapsed entry={running} />
          </PopoverTitle>
          <RunningDescription
            key={running.id}
            entry={running}
            labels={timer.labels}
            setDetails={store.setDetails}
            createLabel={store.createLabel}
            flushRef={flushRef}
            autoFocus={false}
            boxed
            onDone={closeSheet}
          />
          <Button data-variant="destructive" className="timer-sheet-stop" onClick={stop}>
            <StopIcon />
            Stop
          </Button>
        </PopoverContent>
      </Popover>
    </div>
  )
}

export { HeaderTimer }
