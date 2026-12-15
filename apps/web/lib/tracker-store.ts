import { toast } from "@ui-sdk/react/toast"
import { LABEL_COLORS, OfflineError, type Api, type Entry, type Label } from "./api"
import { DESCRIPTION_LIMIT, joinLabelText, unlinkLabel } from "./description"

// The app's one copy of the labels and the running timer, and the one queue every change goes
// through. It lives in the app's layout, above the pages, so the header, the tab's title and
// whichever page is on screen all show the same timer, and a change made anywhere reaches the
// server in the order it was made.
//
// Each page keeps its own list of entries, since each lists different ones, and tells the store
// how to place an entry in it. A change that touches entries, like Stop turning the running timer
// into a finished entry, is handed to every page on screen, and kept in a short log, so a page
// Next kept hidden meanwhile catches up when it's shown again.
//
// Every change shows at once and is sent in the background. A failed write shows a toast, and
// everything is read again once the writes settle, which undoes whatever the server refused.

export type TimerState = {
  labels: Label[]
  running: Entry | null
  // Whether the running timer is known yet: until then the header offers neither Start nor Stop,
  // so it never shows Start over a timer that's running.
  known: boolean
  labelsKnown: boolean
}

// How a change touches a page's list: `place` puts an entry where the page lists it, or takes it
// out when the page doesn't list it.
export type EntriesChange = (
  entries: Entry[],
  place: (entries: Entry[], entry: Entry) => Entry[]
) => Entry[]

type Page = {
  apply: (change: EntriesChange, seq: number) => void
  reload: () => void
}

// A read's start, to tell when it ends whether a write crossed it.
type ReadToken = { generation: number }

const LOG_LIMIT = 200

const messageOf = (cause: unknown) =>
  cause instanceof OfflineError
    ? "Couldn't reach the server, so your change was undone."
    : cause instanceof Error
      ? cause.message
      : "Something went wrong"

const byName = (a: Label, b: Label) => a.name.localeCompare(b.name)

// One toast for a failed read, however many parts of the page were reading.
export function readFailed(cause: unknown) {
  toast.error(messageOf(cause), { id: "read-failed" })
}

export function createTrackerStore(initialApi?: Api) {
  let api = initialApi ?? null
  let state: TimerState = { labels: [], running: null, known: false, labelsKnown: false }
  const listeners = new Set<() => void>()
  const pages = new Set<Page>()
  let log: { seq: number; change: EntriesChange }[] = []
  let seq = 0
  let queue = Promise.resolve()
  let pending = 0
  let writes = 0
  let reads = 0
  let stale = false
  let failed = false
  let settled: (() => void) | undefined
  let starter: ((at?: string) => void) | null = null
  // A start asked for while nothing listens, like a page shown again before the header: it waits
  // for the header, rather than being dropped.
  let waiting: { at?: string } | null = null

  const set = (next: TimerState) => {
    state = next
    listeners.forEach((listener) => listener())
  }

  // Back in view: anything may have changed in another tab or on another device.
  const onVisible = () => {
    if (document.visibilityState !== "visible") return
    void refresh(true)
    pages.forEach((page) => page.reload())
  }

  // Reads the running timer, and the labels too when asked or not known yet. A read that crossed
  // a write could undo it on screen: it's dropped, and everything is read again once the writes
  // settle.
  async function refresh(withLabels = false) {
    if (!api) return
    const read = ++reads
    const generation = writes
    const readLabels = withLabels || !state.labelsKnown
    try {
      const [labels, running] = await Promise.all([
        readLabels ? api.listLabels() : Promise.resolve(null),
        api.getRunning(),
      ])
      if (read !== reads) return
      if (pending > 0) {
        stale = true
        return
      }
      if (generation !== writes) return void refresh(withLabels)
      set({
        labels: labels ?? state.labels,
        running,
        known: true,
        labelsKnown: state.labelsKnown || labels !== null,
      })
    } catch (cause) {
      if (read === reads) readFailed(cause)
    }
  }

  function mutate(
    {
      timer,
      entries,
    }: { timer?: (state: TimerState) => TimerState; entries?: EntriesChange },
    send: (api: Api) => Promise<void>,
    // For writes whose result the server decides, like a timer's start and end times.
    reread = false
  ) {
    if (!api) return
    const target = api
    writes += 1
    pending += 1
    if (reread) stale = true
    if (timer) set(timer(state))
    if (entries) {
      seq += 1
      log.push({ seq, change: entries })
      if (log.length > LOG_LIMIT) log = log.slice(-LOG_LIMIT)
      pages.forEach((page) => page.apply(entries, seq))
    }
    queue = queue.then(async () => {
      try {
        await send(target)
      } catch (cause) {
        if (!failed) toast.error(messageOf(cause))
        failed = true
      }
      pending -= 1
      if (pending === 0) settled?.()
      if (pending === 0 && (stale || failed)) {
        stale = false
        failed = false
        void refresh(true)
        pages.forEach((page) => page.reload())
      }
    })
  }

  // An entry with the label's `#name` text made the label again, as the server does, when its text
  // still fits.
  const joinedTo = (entry: Entry, label: Label): Entry => {
    const description = joinLabelText(entry.description, label)
    if (description === null || description.length > DESCRIPTION_LIMIT) return entry
    return { ...entry, description, labelIds: [...new Set([...entry.labelIds, label.id])] }
  }
  const joinText = (label: Label): EntriesChange => (list, place) => {
    let next = list
    for (const entry of list) {
      const joined = joinedTo(entry, label)
      if (joined !== entry) next = place(next, joined)
    }
    return next
  }

  // The finished entry a running one becomes when it's stopped at `at`.
  const ended = (running: Entry, at: string): EntriesChange => (list, place) =>
    place(list, { ...running, endedAt: at })

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    // The API, given by the first page when the store was made without one, as in tests.
    bind(next: Api) {
      api ??= next
    },
    setOnWritesSettled(next: (() => void) | undefined) {
      settled = next
    },

    // What a page's server read already knows, for a store that doesn't yet: on the first page
    // of a visit. Later pages' copies may be older than what happened here since, so they're not
    // used.
    seed({ labels, running }: { labels?: Label[]; running?: Entry | null }) {
      const next = { ...state }
      if (!state.labelsKnown && labels) {
        next.labels = labels
        next.labelsKnown = true
      }
      if (!state.known && running !== undefined) {
        next.running = running
        next.known = true
      }
      if (next.labelsKnown !== state.labelsKnown || next.known !== state.known) set(next)
    },

    // A page shown: it gets every change from now on, and the ones it missed while hidden, from
    // `since`. The timer is checked again at once, since it may have changed elsewhere. Returns
    // false when the page missed more than the log holds: it must read its list again.
    attach(page: Page, since: number) {
      if (pages.size === 0) document.addEventListener("visibilitychange", onVisible)
      pages.add(page)
      const missed = log.filter((item) => item.seq > since)
      const complete = since >= seq || (log.length > 0 && log[0].seq <= since + 1)
      if (complete) for (const item of missed) page.apply(item.change, item.seq)
      void refresh()
      return {
        complete,
        detach() {
          pages.delete(page)
          if (pages.size === 0) document.removeEventListener("visibilitychange", onVisible)
        },
      }
    },
    seq: () => seq,

    // Reads the running timer and the labels now, as a page with no list of its own does when
    // it's shown, like the home page.
    refresh: () => refresh(true),

    // For a page's own reads of its list, so they follow the same rule as the store's.
    beginRead: (): ReadToken => ({ generation: writes }),
    endRead(token: ReadToken): "ok" | "stale" | "retry" {
      if (pending > 0) {
        stale = true
        return "stale"
      }
      return token.generation === writes ? "ok" : "retry"
    },

    // `at` is when to start from, now unless given, like the moment the home page's play button
    // was pressed. A timer already running stops there. `details` starts it already described,
    // as an assistant's start_timer does; its labels must exist, like ones createLabel returned.
    start(at?: string, details?: { description: string; labelIds: string[] }) {
      const now = at ?? new Date().toISOString()
      const id = crypto.randomUUID()
      const was = state.running
      const description = details?.description ?? ""
      const labelIds = details?.labelIds ?? []
      mutate(
        {
          timer: (current) => ({
            ...current,
            running: { id, description, labelIds, startedAt: now, endedAt: null },
          }),
          entries: was ? ended(was, now) : undefined,
        },
        async (api) => {
          await api.startTimer(id, now)
          if (description || labelIds.length > 0) await api.setEntryDetails(id, description, labelIds)
        },
        true
      )
      return id
    },

    stop() {
      const was = state.running
      if (!was) return
      const now = new Date().toISOString()
      mutate(
        { timer: (current) => ({ ...current, running: null }), entries: ended(was, now) },
        (api) => api.stopTimer(now),
        true
      )
    },

    setDetails(id: string, description: string, labelIds: string[]) {
      mutate(
        {
          timer: (current) =>
            current.running?.id === id
              ? { ...current, running: { ...current.running, description, labelIds } }
              : current,
          entries: (list, place) => {
            const listed = list.find((entry) => entry.id === id)
            return listed ? place(list, { ...listed, description, labelIds }) : list
          },
        },
        (api) => api.setEntryDetails(id, description, labelIds)
      )
    },

    // A new label joins the entries that name it as plain text, like those a deleted one left,
    // here at once and on the server as it saves.
    createLabel(name: string, color?: string): Label {
      const existing = state.labels.find((label) => label.name.toLowerCase() === name.toLowerCase())
      if (existing) return existing
      const label = {
        id: crypto.randomUUID(),
        name,
        color: color ?? LABEL_COLORS[state.labels.length % LABEL_COLORS.length],
      }
      mutate(
        {
          timer: (current) => ({
            ...current,
            labels: [...current.labels, label].sort(byName),
            running: current.running ? joinedTo(current.running, label) : null,
          }),
          entries: joinText(label),
        },
        (api) => api.createLabel(label)
      )
      return label
    },

    // Renames or recolours a label: every entry shows it at once, since descriptions point to the
    // label's id. A new name joins the entries that say it as text, as creating one does. Refused
    // when another label has the name.
    updateLabel(label: Label): string | null {
      const old = state.labels.find((other) => other.id === label.id)
      if (!old) return "That label no longer exists."
      const taken = state.labels.find(
        (other) => other.id !== label.id && other.name.toLowerCase() === label.name.toLowerCase()
      )
      if (taken) return `There's already a label called “${taken.name}”.`
      const renamed = old.name.toLowerCase() !== label.name.toLowerCase()
      mutate(
        {
          timer: (current) => ({
            ...current,
            labels: current.labels.map((other) => (other.id === label.id ? label : other)).sort(byName),
            running: current.running && renamed ? joinedTo(current.running, label) : current.running,
          }),
          entries: renamed ? joinText(label) : undefined,
        },
        (api) => api.updateLabel(label)
      )
      return null
    },

    // Deletes a label. Its entries keep their time, and say `#name` as plain text where it was,
    // so making the label again, as Undo does, joins them back.
    deleteLabel(id: string) {
      const label = state.labels.find((other) => other.id === id)
      if (!label) return
      const unlink = (entry: Entry): Entry =>
        entry.labelIds.includes(id) || entry.description.includes(`#<label:${id}>`)
          ? {
              ...entry,
              description: unlinkLabel(entry.description, label),
              labelIds: entry.labelIds.filter((other) => other !== id),
            }
          : entry
      mutate(
        {
          timer: (current) => ({
            ...current,
            labels: current.labels.filter((other) => other.id !== id),
            running: current.running ? unlink(current.running) : null,
          }),
          entries: (list) => list.map(unlink),
        },
        (api) => api.deleteLabel(id)
      )
    },

    // Undoes a delete: the label again, with its id, color and name, joining back the entries
    // its name was left on as text.
    restoreLabel(label: Label) {
      if (state.labels.some((other) => other.name.toLowerCase() === label.name.toLowerCase())) return
      mutate(
        {
          timer: (current) => ({
            ...current,
            labels: [...current.labels, label].sort(byName),
            running: current.running ? joinedTo(current.running, label) : null,
          }),
          entries: joinText(label),
        },
        (api) => api.createLabel(label)
      )
    },

    // A running entry is the timer, like its start moved earlier; a finished one goes in the lists.
    saveEntry(entry: Entry, create: boolean, reread = false) {
      mutate(
        entry.endedAt === null
          ? { timer: (current) => ({ ...current, running: entry }) }
          : { entries: (list, place) => place(list, entry) },
        (api) => api.saveEntry(entry, create),
        reread
      )
    },

    deleteEntry(id: string, reread = false) {
      mutate(
        { entries: (list) => list.filter((entry) => entry.id !== id) },
        (api) => api.deleteEntry(id),
        reread
      )
    },

    // A page asking for a timer, like Track opened from the home page's play button, starts it
    // through the header, so its description takes focus as a Start pressed there would.
    listenStart(start: (at?: string) => void) {
      starter = start
      if (waiting) {
        const { at } = waiting
        waiting = null
        start(at)
      }
      return () => {
        if (starter === start) starter = null
      }
    },
    requestStart(at?: string) {
      if (starter) starter(at)
      else waiting = { at }
    },
  }
}

export type TrackerStore = ReturnType<typeof createTrackerStore>
