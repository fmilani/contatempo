"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { matchesFilter, type Api, type Entry } from "@/lib/api"
import { filterKey, type HistoryData, type TodayData } from "@/lib/history-query"
import { readFailed } from "@/lib/tracker-store"
import { rangeToInstants, rangeToInstantsIn, type DayRange } from "@/lib/time"
import { useTimeZone } from "./time-zone"
import { useTimerState, useTrackerStore } from "./timer-slot"

const byNewest = (a: Entry, b: Entry) =>
  Date.parse(b.startedAt) - Date.parse(a.startedAt) || a.id.localeCompare(b.id)

// A page's entries, and the app's labels and running timer, which live in the layout's store
// (lib/tracker-store.ts) so every page and the header share them. The page keeps only its own
// list: the entries of its days and labels. Changes go through the store's one queue; the ones
// that touch entries come back here to be placed in the list.
export type TrackerQuery = { range: DayRange | null; labelIds: string[] }

export type TrackerOptions = {
  // Labels and entries the server already read for these days, and on Today the running timer too.
  // The page starts with them.
  initial?: HistoryData | TodayData
  // Called once a run of writes reaches the server, so cached pages can be cleared.
  onWritesSettled?: () => void
}

const noLabels: string[] = []
const noEntries: Entry[] = []

function useTracker(
  api: Api,
  query: TrackerQuery,
  { initial, onWritesSettled }: TrackerOptions = {}
) {
  const store = useTrackerStore()
  const timer = useTimerState() ?? store.get()
  const { range } = query
  const labelIds = query.labelIds ?? noLabels
  // The page's time zone: the user's, from the tz cookie, so days here match the server's.
  const timeZone = useTimeZone()
  const { from, to } = range
    ? timeZone
      ? rangeToInstantsIn(range, timeZone)
      : rangeToInstants(range)
    : { from: undefined, to: undefined }
  // The server's data fits only when it read the same instants: on a first visit it may not have
  // known the time zone yet.
  const seeded = initial?.filterKey === filterKey(from, to, labelIds) ? initial : undefined
  const [entries, setEntries] = useState<Entry[] | null>(() => seeded?.entries ?? null)
  const entriesRef = useRef(entries)
  // The last change from the store this list has, so one shown again after being hidden gets the
  // ones it missed. A list read from the server has them all as of when the read began.
  const [startSeq] = useState(() => store.seq())
  const seen = useRef(startSeq)
  const startsSeeded = useRef(seeded !== undefined)

  const commit = (next: Entry[] | null) => {
    entriesRef.current = next
    setEntries(next)
  }

  // Where this page lists an entry: by newest, if its days and labels match.
  const place = (list: Entry[], entry: Entry) => {
    const rest = list.filter((other) => other.id !== entry.id)
    if (!matchesFilter(entry, { from, to, labelIds })) return rest
    return [...rest, entry].sort(byNewest)
  }
  const placeRef = useRef(place)
  useLayoutEffect(() => {
    placeRef.current = place
  })

  const load = useCallback(async () => {
    const readEntries = () => api.listEntries({ from, to, labelIds })
    while (true) {
      const token = store.beginRead()
      const asOf = store.seq()
      try {
        const next = await readEntries()
        // A read that crossed a write could undo it on screen: the store reads again once the
        // writes settle, or now, when one landed in between.
        const result = store.endRead(token)
        if (result === "stale") return
        if (result === "retry") continue
        seen.current = Math.max(seen.current, asOf)
        commit(next)
      } catch (cause) {
        readFailed(cause)
      }
      return
    }
  }, [api, store, from, to, labelIds])

  const loadRef = useRef(load)
  useLayoutEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    store.setOnWritesSettled(onWritesSettled)
  }, [store, onWritesSettled])

  // On the page from the start: what the server read seeds the store, if it knows nothing yet,
  // before paint, so the header shows the timer at once. Then the list follows the store's
  // changes, and catches up on the ones it missed while Next kept it hidden.
  useLayoutEffect(() => {
    store.bind(api)
    if (seeded) {
      store.seed({ labels: seeded.labels, running: (seeded as Partial<TodayData>).running })
    }
    const attached = store.attach(
      {
        apply(change, at) {
          seen.current = Math.max(seen.current, at)
          const current = entriesRef.current
          if (current) commit(change(current, placeRef.current))
        },
        reload: () => void loadRef.current(),
      },
      seen.current
    )
    if (!attached.complete) void loadRef.current()
    return attached.detach
    // Seeding is for the first render only; later changes to the server's copy are older than the
    // store, and are ignored.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, api])

  // A new period or filter reads its list; the first one starts with the server's, when it fits.
  useEffect(() => {
    if (startsSeeded.current) {
      startsSeeded.current = false
      return
    }
    void load()
  }, [load])

  return {
    labels: timer.labels,
    running: timer.running,
    runningKnown: timer.known,
    entries: entries ?? (entries === null ? null : noEntries),
    filter: { from, to, labelIds },
    start: store.start,
    stop: store.stop,
    setDetails: store.setDetails,
    createLabel: store.createLabel,
    saveEntry: (entry: Entry, create: boolean) => store.saveEntry(entry, create),
    deleteEntry: (id: string) => store.deleteEntry(id),
  }
}

export { useTracker }
