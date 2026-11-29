"use client"

import { toast } from "@ui-sdk/react/toast"
import { useCallback, useEffect, useRef, useState } from "react"
import { LABEL_COLORS, matchesFilter, OfflineError, type Api, type Entry, type Label } from "@/lib/api"
import { filterKey, type HistoryData } from "@/lib/history-query"
import { dateKey, keepRecentDays, rangeToInstants, startOfDay, type DayRange } from "@/lib/time"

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

// How many of the newest entries Recent asks for first: enough to hold two days almost always.
export const RECENT_PAGE = 50

// The finished entries of the `days` most recent local days that have any. One request for the
// newest entries usually covers them: when an older entry comes after the kept days, or there are
// no more entries, those days are whole. Only when the page ends inside them (a very busy day)
// does it look for where the days start, one small request per day, then lists them.
async function listRecentDays(api: Api, days: number) {
  const newest = await api.listEntries({ labelIds: [], limit: RECENT_PAGE })
  const kept = keepRecentDays(newest, days)
  if (newest.length < RECENT_PAGE || kept.length < newest.length) return kept

  let from: string | undefined
  for (let day = 0; day < days; day++) {
    const [latest] = await api.listEntries({ to: from, labelIds: [], limit: 1 })
    if (!latest) break
    from = startOfDay(latest.startedAt)
  }
  return from ? api.listEntries({ from, labelIds: [] }) : []
}

// Every change shows at once and is sent in the background, one write at a time so they reach
// the server in the order they were made. A failed write shows a toast, and the data is read
// again once the writes settle, which undoes whatever the server refused.
// `days` lists the entries of that many most recent days with entries, instead of filtering.
export type TrackerQuery = { range: DayRange | null; labelIds: string[]; days?: number }

export type TrackerOptions = {
  // Labels and entries the server already read for these filters. The page starts with them and
  // reads only the running timer, which is always read fresh.
  initial?: HistoryData
  // Called once a run of writes reaches the server, so cached pages can be cleared.
  onWritesSettled?: () => void
}

const noLabels: string[] = []

function useTracker(
  api: Api,
  { range, labelIds = noLabels, days }: TrackerQuery,
  { initial, onWritesSettled }: TrackerOptions = {}
) {
  const { from, to } = range ? rangeToInstants(range) : { from: undefined, to: undefined }
  // The server's data fits only when it read the same instants: on a first visit it may not have
  // known the time zone yet.
  const seeded = initial?.filterKey === filterKey(from, to, labelIds) ? initial : undefined
  const [data, setData] = useState<Data>(() =>
    seeded
      ? { labels: seeded.labels, running: null, entries: seeded.entries }
      : { labels: [], running: null, entries: null }
  )
  const startsSeeded = useRef(seeded !== undefined)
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
    for (;;) {
      const read = ++reads.current
      const generation = writes.current
      try {
        const [labels, running, entries] = await Promise.all([
          api.listLabels(),
          api.getRunning(),
          days ? listRecentDays(api, days) : api.listEntries({ from, to, labelIds }),
        ])
        if (read !== reads.current) return
        // A read that crossed a write could undo it on screen: read again once the writes settle.
        if (pending.current > 0) {
          stale.current = true
          return
        }
        if (generation !== writes.current) continue
        commit({ labels, running, entries })
      } catch (cause) {
        if (read === reads.current) toast.error(messageOf(cause))
      }
      return
    }
  }, [api, from, to, labelIds, days])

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
    return days ? keepRecentDays(sorted, days) : sorted
  }
  // Whether removing `id` from the list empties its day, so Recent must read again for an older
  // day to take its place. Changes inside a day, or that only add, keep the list right by
  // themselves: place() inserts and trims it.
  const leavesDayEmpty = (id: string, nextStartedAt?: string) => {
    if (days === undefined) return false
    const listed = dataRef.current.entries?.find((entry) => entry.id === id)
    if (!listed) return false
    const day = dateKey(new Date(listed.startedAt))
    if (nextStartedAt && dateKey(new Date(nextStartedAt)) === day) return false
    return !dataRef.current.entries?.some(
      (entry) => entry.id !== id && dateKey(new Date(entry.startedAt)) === day
    )
  }
  const stopRunning = (current: Data, at: string): Data =>
    current.running
      ? { ...current, running: null, entries: place(current.entries, { ...current.running, endedAt: at }) }
      : current

  return {
    ...data,
    filter,

    start() {
      const now = new Date().toISOString()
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
