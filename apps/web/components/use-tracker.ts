"use client"

import { toast } from "@ui-sdk/react/toast"
import { useCallback, useEffect, useRef, useState } from "react"
import { LABEL_COLORS, matchesFilter, OfflineError, type Api, type Entry, type Label } from "@/lib/api"
import { filterKey, type HistoryData } from "@/lib/history-query"
import { listRecentDays, type RecentData } from "@/lib/recent"
import {
  dateKey,
  keepRecentDays,
  rangeToInstants,
  rangeToInstantsIn,
  type DayRange,
} from "@/lib/time"
import { useTimeZone } from "./time-zone"

type Data = { labels: Label[]; running: Entry | null; entries: Entry[] | null }

const messageOf = (cause: unknown) =>
  cause instanceof OfflineError
    ? "Couldn't reach the server, so your change was undone."
    : cause instanceof Error
      ? cause.message
      : "Something went wrong"

const byNewest = (a: Entry, b: Entry) =>
  Date.parse(b.startedAt) - Date.parse(a.startedAt) || a.id.localeCompare(b.id)

const byName = (a: Label, b: Label) => a.name.localeCompare(b.name)

// Every change shows at once and is sent in the background, one write at a time so they reach
// the server in the order they were made. A failed write shows a toast, and the data is read
// again once the writes settle, which undoes whatever the server refused.
// `days` lists the entries of that many most recent days with entries, instead of filtering.
export type TrackerQuery = { range: DayRange | null; labelIds: string[]; days?: number }

export type TrackerOptions = {
  // Labels and entries the server already read for these filters. The page starts with them and
  // reads only the running timer, which is always read fresh.
  initial?: HistoryData
  // The Timer page's: labels, Recent's days and the running timer, read in the page's time zone.
  // The page starts with all three, and still reads the running timer again at once, since it may
  // have been started or stopped elsewhere since.
  initialRecent?: RecentData
  // Called once a run of writes reaches the server, so cached pages can be cleared.
  onWritesSettled?: () => void
  // The running timer as the page shown before this one had it, when there was one: fresher than
  // the server's copy, which a prefetch may have read before a timer was started or stopped here.
  // The page starts with it, so the header shows the timer at once, and still reads it again.
  knownRunning?: { running: Entry | null }
}

const noLabels: string[] = []

function useTracker(
  api: Api,
  query: TrackerQuery,
  { initial, initialRecent, onWritesSettled, knownRunning }: TrackerOptions = {}
) {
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
  const [data, setData] = useState<Data>(() => {
    const base: Data = seededRecent
      ? { labels: seededRecent.labels, running: seededRecent.running, entries: seededRecent.entries }
      : seeded
        ? { labels: seeded.labels, running: null, entries: seeded.entries }
        : { labels: [], running: null, entries: null }
    return knownRunning ? { ...base, running: knownRunning.running } : base
  })
  // Whether the running timer is known yet: the header offers Start or Stop only once it is, so
  // it never shows Start over a timer that's running.
  const [runningKnown, setRunningKnown] = useState(
    knownRunning !== undefined || seededRecent !== undefined
  )
  const startsSeeded = useRef(seeded !== undefined || seededRecent !== undefined)
  const dataRef = useRef(data)
  const queue = useRef(Promise.resolve())
  const pending = useRef(0)
  const writes = useRef(0)
  const reads = useRef(0)
  const stale = useRef(false)
  const failed = useRef(false)
  const settledRef = useRef(onWritesSettled)
  useEffect(() => {
    settledRef.current = onWritesSettled
  })

  const commit = (next: Data) => {
    dataRef.current = next
    setData(next)
  }

  const load = useCallback(async () => {
    // Recent's days, or the entries the filters match. Out here rather than inline, since the
    // React Compiler can't yet compile a conditional inside a try block.
    const readEntries = () =>
      days ? listRecentDays(api, days, timeZone) : api.listEntries({ from, to, labelIds })
    while (true) {
      const read = ++reads.current
      const generation = writes.current
      try {
        const [labels, running, entries] = await Promise.all([
          api.listLabels(),
          api.getRunning(),
          readEntries(),
        ])
        if (read !== reads.current) return
        // A read that crossed a write could undo it on screen: read again once the writes settle.
        if (pending.current > 0) {
          stale.current = true
          return
        }
        if (generation !== writes.current) continue
        commit({ labels, running, entries })
        setRunningKnown(true)
      } catch (cause) {
        if (read === reads.current) toast.error(messageOf(cause))
      }
      return
    }
  }, [api, from, to, labelIds, days, timeZone])

  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })

  // With the server's data, only the running timer is read; it's never cached.
  const loadRunning = useCallback(async () => {
    const read = ++reads.current
    const generation = writes.current
    try {
      const running = await api.getRunning()
      if (read !== reads.current) return
      if (pending.current > 0) {
        stale.current = true
        return
      }
      if (generation !== writes.current) return void loadRef.current()
      commit({ ...dataRef.current, running })
      setRunningKnown(true)
    } catch (cause) {
      if (read === reads.current) toast.error(messageOf(cause))
    }
  }, [api])

  useEffect(() => {
    const first = startsSeeded.current
    startsSeeded.current = false
    // Both only set state after their requests resolve.
    void (first ? loadRunning() : load())
    const onVisible = () => document.visibilityState === "visible" && void load()
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [load, loadRunning])

  // `reread` is for writes whose result the server decides, like a timer's start and end times.
  function mutate(apply: (data: Data) => Data, send: () => Promise<void>, reread = false) {
    writes.current += 1
    pending.current += 1
    if (reread) stale.current = true
    commit(apply(dataRef.current))
    queue.current = queue.current.then(async () => {
      try {
        await send()
      } catch (cause) {
        if (!failed.current) toast.error(messageOf(cause))
        failed.current = true
      }
      pending.current -= 1
      if (pending.current === 0) settledRef.current?.()
      if (pending.current === 0 && (stale.current || failed.current)) {
        stale.current = false
        failed.current = false
        void loadRef.current()
      }
    })
  }

  const filter = { from, to, labelIds }
  const place = (entries: Entry[] | null, entry: Entry) => {
    if (!entries) return entries
    const rest = entries.filter((other) => other.id !== entry.id)
    if (!matchesFilter(entry, filter)) return rest
    const sorted = [...rest, entry].sort(byNewest)
    return days ? keepRecentDays(sorted, days, timeZone) : sorted
  }
  // Whether removing `id` from the list empties its day, so Recent must read again for an older
  // day to take its place. Changes inside a day, or that only add, keep the list right by
  // themselves: place() inserts and trims it.
  const leavesDayEmpty = (id: string, nextStartedAt?: string) => {
    if (days === undefined) return false
    const listed = dataRef.current.entries?.find((entry) => entry.id === id)
    if (!listed) return false
    const day = dateKey(new Date(listed.startedAt), timeZone)
    if (nextStartedAt && dateKey(new Date(nextStartedAt), timeZone) === day) return false
    return !dataRef.current.entries?.some(
      (entry) => entry.id !== id && dateKey(new Date(entry.startedAt), timeZone) === day
    )
  }
  const stopRunning = (current: Data, at: string): Data =>
    current.running
      ? { ...current, running: null, entries: place(current.entries, { ...current.running, endedAt: at }) }
      : current

  return {
    ...data,
    filter,
    runningKnown,

    // The running timer changed on another page while this one was hidden, as Next keeps the tab
    // you left: take it, and read again, since the list changed with it.
    adoptRunning(running: Entry | null) {
      const current = dataRef.current.running
      if (current?.id === running?.id && current?.startedAt === running?.startedAt) return
      commit({ ...dataRef.current, running })
      setRunningKnown(true)
      void loadRef.current()
    },

    // `at` is when to start from, now unless given, like the moment the home page's play button
    // was pressed.
    start(at?: string) {
      const now = at ?? new Date().toISOString()
      const id = crypto.randomUUID()
      mutate(
        (current) => ({
          ...stopRunning(current, now),
          running: { id, description: "", labelIds: [], startedAt: now, endedAt: null },
        }),
        () => api.startTimer(id, now),
        true
      )
    },

    stop() {
      const now = new Date().toISOString()
      mutate((current) => stopRunning(current, now), () => api.stopTimer(now), true)
    },

    setDetails(id: string, description: string, labelIds: string[]) {
      mutate(
        (current) => {
          const listed = current.entries?.find((entry) => entry.id === id)
          return {
            ...current,
            running:
              current.running?.id === id ? { ...current.running, description, labelIds } : current.running,
            entries: listed ? place(current.entries, { ...listed, description, labelIds }) : current.entries,
          }
        },
        () => api.setEntryDetails(id, description, labelIds)
      )
    },

    createLabel(name: string): Label {
      const { labels } = dataRef.current
      const existing = labels.find((label) => label.name.toLowerCase() === name.toLowerCase())
      if (existing) return existing
      const label = {
        id: crypto.randomUUID(),
        name,
        color: LABEL_COLORS[labels.length % LABEL_COLORS.length],
      }
      mutate(
        (current) => ({ ...current, labels: [...current.labels, label].sort(byName) }),
        () => api.createLabel(label)
      )
      return label
    },

    saveEntry(entry: Entry, create: boolean) {
      const reread = !create && leavesDayEmpty(entry.id, entry.startedAt)
      mutate(
        (current) =>
          entry.endedAt === null
            ? { ...current, running: entry }
            : { ...current, entries: place(current.entries, entry) },
        () => api.saveEntry(entry, create),
        // New times that move an entry off a recent day can empty it: an older one takes its place.
        reread
      )
    },

    deleteEntry(id: string) {
      const reread = leavesDayEmpty(id)
      mutate(
        (current) => ({
          ...current,
          entries: current.entries?.filter((entry) => entry.id !== id) ?? null,
        }),
        () => api.deleteEntry(id),
        // Recent reads again when the delete empties a day, so an older day takes its place.
        reread
      )
    },
  }
}

export { useTracker }
