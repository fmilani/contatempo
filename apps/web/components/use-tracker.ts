"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { matchesFilter, type Api, type Entry, type EntryFilter } from "@/lib/api"
import { filterKey, type HistoryData, type TodayData } from "@/lib/history-query"
import { readFailed } from "@/lib/tracker-store"
import { rangeToInstants, rangeToInstantsIn, type DayRange } from "@/lib/time"
import { useTimeZone } from "./time-zone"
import { useTimerState, useTrackerStore } from "./timer-slot"

const byNewest = (a: Entry, b: Entry) =>
  Date.parse(b.startedAt) - Date.parse(a.startedAt) || a.id.localeCompare(b.id)

// A page's entries, and the app's labels and running timer, which live in the layout's store
// (lib/tracker-store.ts) so every page and the header share them. The page keeps only its own
// lists: the entries of its days and labels. Changes go through the store's one queue; the ones
// that touch entries come back here to be placed in the lists.
//
// The lists are kept per period, so a period seen before shows again at once. Each one follows
// the store's changes, as the one on screen does, so it stays right while it's out of view. Back
// in view after a while, or after a write the server may have changed, they're all marked stale:
// the ones on screen are read again at once, the others when they're shown again.
export type TrackerQuery = {
  range: DayRange | null
  labelIds: string[]
  // A period the page shows next to this one, like History's comparison with the period before:
  // read along with it, and seeded from the server's `previous`.
  compare?: DayRange
  // Periods the page may well show next, like the ones its arrows step to: read ahead, quietly.
  prefetch?: DayRange[]
}

export type TrackerOptions = {
  // Labels and entries the server already read for these days, and on Today the running timer too.
  // The page starts with them.
  initial?: HistoryData | TodayData
  // Called once a run of writes reaches the server, so cached pages can be cleared.
  onWritesSettled?: () => void
}

type List = { filter: EntryFilter; entries: Entry[]; stale: boolean }
type Lists = ReadonlyMap<string, List>

// How many periods are kept: the ones on screen and read ahead, and some seen before.
const KEEP = 24

const noLabels: string[] = []
const noEntries: Entry[] = []

const keyOf = ({ from, to, labelIds }: EntryFilter) => filterKey(from, to, labelIds)

// Where a list with `filter` has an entry: by newest, if its days and labels match.
const placeIn = (filter: EntryFilter) => (list: Entry[], entry: Entry) => {
  const rest = list.filter((other) => other.id !== entry.id)
  if (!matchesFilter(entry, filter)) return rest
  return [...rest, entry].sort(byNewest)
}

function useTracker(
  api: Api,
  query: TrackerQuery,
  { initial, onWritesSettled }: TrackerOptions = {}
) {
  const store = useTrackerStore()
  const timer = useTimerState() ?? store.get()
  const labelIds = query.labelIds ?? noLabels
  // The page's time zone: the user's, from the tz cookie, so days here match the server's.
  const timeZone = useTimeZone()
  const filterFor = (range: DayRange | null): EntryFilter => {
    const { from, to } = range
      ? timeZone
        ? rangeToInstantsIn(range, timeZone)
        : rangeToInstants(range)
      : { from: undefined, to: undefined }
    return { from, to, labelIds }
  }
  const filter = filterFor(query.range)
  const key = keyOf(filter)
  const compare = query.compare ? filterFor(query.compare) : null
  // On screen first, so it's read first; then the comparison, then what's read ahead.
  const wanted = [filter, ...(compare ? [compare] : []), ...(query.prefetch ?? []).map(filterFor)]
  const wantedKey = wanted.map(keyOf).join("|")

  // The server's data fits only when it read the same instants: on a first visit it may not have
  // known the time zone yet. Its `previous` is the period before, for the comparison.
  const [lists, setListsState] = useState<Lists>(() => {
    const seeded = new Map<string, List>()
    if (initial?.filterKey !== key) return seeded
    seeded.set(key, { filter, entries: initial.entries, stale: false })
    const previous = (initial as Partial<HistoryData>).previous
    if (compare && previous) seeded.set(keyOf(compare), { filter: compare, entries: previous, stale: false })
    return seeded
  })
  const listsRef = useRef(lists)
  const setLists = (update: (current: Lists) => Lists) => {
    listsRef.current = update(listsRef.current)
    setListsState(listsRef.current)
  }
  const setListsRef = useRef(setLists)
  const wantedRef = useRef(wanted)
  useLayoutEffect(() => {
    setListsRef.current = setLists
    wantedRef.current = wanted
  })

  // The last change from the store the lists have, so ones shown again after being hidden get the
  // ones they missed. A list read from the server has them all as of when the read began.
  const [startSeq] = useState(() => store.seq())
  const seen = useRef(startSeq)
  // The latest read of each period: an older one answering late is dropped.
  const readSeq = useRef(new Map<string, number>())

  const read = useCallback(
    async (target: EntryFilter, quiet: boolean) => {
      const at = keyOf(target)
      const mine = (readSeq.current.get(at) ?? 0) + 1
      readSeq.current.set(at, mine)
      while (true) {
        const token = store.beginRead()
        const asOf = store.seq()
        try {
          const entries = await api.listEntries(target)
          if (readSeq.current.get(at) !== mine) return
          // A read that crossed a write could undo it on screen: the store reads again once the
          // writes settle, or now, when one landed in between.
          const result = store.endRead(token)
          if (result === "stale") return
          if (result === "retry") continue
          seen.current = Math.max(seen.current, asOf)
          setListsRef.current((current) => {
            const next = new Map(current)
            // Last in is the most recently read, so the oldest are let go first.
            next.delete(at)
            next.set(at, { filter: target, entries, stale: false })
            const keep = new Set(wantedRef.current.map(keyOf))
            for (const old of next.keys()) {
              if (next.size <= KEEP) break
              if (!keep.has(old)) next.delete(old)
            }
            return next
          })
        } catch (cause) {
          // Reading ahead fails quietly: the period is read again when it's shown.
          if (!quiet) readFailed(cause)
        }
        return
      }
    },
    [api, store]
  )

  // Reads the periods wanted that aren't known, or are stale.
  const readWanted = useCallback(() => {
    wantedRef.current.forEach((target, index) => {
      const known = listsRef.current.get(keyOf(target))
      if (!known || known.stale) void read(target, index > 0)
    })
  }, [read])

  // Anything may have changed: every period is stale, and the ones on screen are read again.
  const reloadRef = useRef(() => {})
  useLayoutEffect(() => {
    reloadRef.current = () => {
      setListsRef.current((current) => {
        const next = new Map<string, List>()
        for (const [at, list] of current) next.set(at, { ...list, stale: true })
        return next
      })
      readWanted()
    }
  })

  useEffect(() => {
    store.setOnWritesSettled(onWritesSettled)
  }, [store, onWritesSettled])

  // On the page from the start: what the server read seeds the store, if it knows nothing yet,
  // before paint, so the header shows the timer at once. Then the lists follow the store's
  // changes, and catch up on the ones they missed while Next kept the page hidden.
  useLayoutEffect(() => {
    store.bind(api)
    if (initial?.filterKey === key) {
      store.seed({ labels: initial.labels, running: (initial as Partial<TodayData>).running })
    }
    const attached = store.attach(
      {
        apply(change, at) {
          seen.current = Math.max(seen.current, at)
          setListsRef.current((current) => {
            const next = new Map<string, List>()
            for (const [period, list] of current) {
              next.set(period, { ...list, entries: change(list.entries, placeIn(list.filter)) })
            }
            return next
          })
        },
        reload: () => reloadRef.current(),
      },
      seen.current
    )
    if (!attached.complete) reloadRef.current()
    return attached.detach
    // Seeding is for the first render only; later changes to the server's copy are older than the
    // store, and are ignored.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, api])

  // A new period reads what it needs that isn't known; the first starts with the server's, when
  // it fits.
  useEffect(() => {
    readWanted()
  }, [readWanted, wantedKey])

  const entriesOf = (at: EntryFilter) => lists.get(keyOf(at))?.entries ?? null
  const entries = entriesOf(filter)

  // The store's labels, once it has them. Before, like on the server, which renders the page
  // without the store ever being seeded, the server's own: the HTML then has the time by label,
  // and it doesn't appear, pushing the list down, once the browser seeds the store.
  const labels = timer.labelsKnown || initial?.filterKey !== key ? timer.labels : initial.labels

  return {
    labels,
    running: timer.running,
    runningKnown: timer.known,
    entries: entries ?? (entries === null ? null : noEntries),
    // The comparison's entries, or null until they're known.
    compared: compare ? entriesOf(compare) : null,
    // Any period's entries, when they're known: one shown a moment ago, say.
    entriesFor: (range: DayRange) => entriesOf(filterFor(range)),
    filterFor,
    filter,
    start: store.start,
    stop: store.stop,
    setDetails: store.setDetails,
    createLabel: store.createLabel,
    updateLabel: store.updateLabel,
    deleteLabel: store.deleteLabel,
    restoreLabel: store.restoreLabel,
    saveEntry: (entry: Entry, create: boolean) => store.saveEntry(entry, create),
    deleteEntry: (id: string) => store.deleteEntry(id),
  }
}

export { useTracker }
