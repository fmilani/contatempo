"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { matchesFilter, type Api, type Entry } from "@/lib/api"
import { filterKey, type HistoryData } from "@/lib/history-query"
import { listRecentDays, type RecentData } from "@/lib/recent"
import { readFailed } from "@/lib/tracker-store"
import {
  dateKey,
  keepRecentDays,
  rangeToInstants,
  rangeToInstantsIn,
  type DayRange,
} from "@/lib/time"
import { useTimeZone } from "./time-zone"
import { useTimerState, useTrackerStore } from "./timer-slot"

const byNewest = (a: Entry, b: Entry) =>
  Date.parse(b.startedAt) - Date.parse(a.startedAt) || a.id.localeCompare(b.id)

// A page's entries, and the app's labels and running timer, which live in the layout's store
// (lib/tracker-store.ts) so every page and the header share them. The page keeps only its own
// list: the entries its filters match, or Recent's days. Changes go through the store's one
// queue; the ones that touch entries come back here to be placed in the list.
// `days` lists the entries of that many most recent days with entries, instead of filtering.
export type TrackerQuery = { range: DayRange | null; labelIds: string[]; days?: number }

export type TrackerOptions = {
  // Labels and entries the server already read for these filters. The page starts with them.
  initial?: HistoryData
  // The Timer page's: labels, Recent's days and the running timer, read in the page's time zone.
  initialRecent?: RecentData
  // Called once a run of writes reaches the server, so cached pages can be cleared.
  onWritesSettled?: () => void
}

const noLabels: string[] = []
const noEntries: Entry[] = []

function useTracker(
  api: Api,
  query: TrackerQuery,
  { initial, initialRecent, onWritesSettled }: TrackerOptions = {}
) {
  const store = useTrackerStore()
  const timer = useTimerState() ?? store.get()
  const { range, days } = query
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
  // Recent's days fit only when the server read them in the same zone the page shows.
  const seededRecent =
    days !== undefined && initialRecent?.timeZone === timeZone ? initialRecent : undefined
  const [entries, setEntries] = useState<Entry[] | null>(
    () => seededRecent?.entries ?? seeded?.entries ?? null
  )
  const entriesRef = useRef(entries)
  // The last change from the store this list has, so one shown again after being hidden gets the
  // ones it missed. A list read from the server has them all as of when the read began.
  const [startSeq] = useState(() => store.seq())
  const seen = useRef(startSeq)
  const startsSeeded = useRef(seeded !== undefined || seededRecent !== undefined)

  const commit = (next: Entry[] | null) => {
    entriesRef.current = next
    setEntries(next)
  }

  // Where this page lists an entry: by newest, if its filters match, and for Recent only within
  // its days.
  const place = (list: Entry[], entry: Entry) => {
    const rest = list.filter((other) => other.id !== entry.id)
    if (!matchesFilter(entry, { from, to, labelIds })) return rest
    const sorted = [...rest, entry].sort(byNewest)
    return days ? keepRecentDays(sorted, days, timeZone) : sorted
  }
  const placeRef = useRef(place)
  useLayoutEffect(() => {
    placeRef.current = place
  })

  const load = useCallback(async () => {
    // Recent's days, or the entries the filters match. Out here rather than inline, since the
    // React Compiler can't yet compile a conditional inside a try block.
    const readEntries = () =>
      days ? listRecentDays(api, days, timeZone) : api.listEntries({ from, to, labelIds })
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
  }, [api, store, from, to, labelIds, days, timeZone])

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
    if (seededRecent) store.seed({ labels: seededRecent.labels, running: seededRecent.running })
    else if (seeded) store.seed({ labels: seeded.labels })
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

  // Whether removing `id` from the list empties its day, so Recent must read again for an older
  // day to take its place. Changes inside a day, or that only add, keep the list right by
  // themselves: place() inserts and trims it.
  const leavesDayEmpty = (id: string, nextStartedAt?: string) => {
    if (days === undefined) return false
    const listed = entriesRef.current?.find((entry) => entry.id === id)
    if (!listed) return false
    const day = dateKey(new Date(listed.startedAt), timeZone)
    if (nextStartedAt && dateKey(new Date(nextStartedAt), timeZone) === day) return false
    return !entriesRef.current?.some(
      (entry) => entry.id !== id && dateKey(new Date(entry.startedAt), timeZone) === day
    )
  }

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
    saveEntry(entry: Entry, create: boolean) {
      // New times that move an entry off a recent day can empty it: an older one takes its place.
      store.saveEntry(entry, create, !create && leavesDayEmpty(entry.id, entry.startedAt))
    },
    deleteEntry(id: string) {
      // Recent reads again when the delete empties a day, so an older day takes its place.
      store.deleteEntry(id, leavesDayEmpty(id))
    },
  }
}

export { useTracker }
