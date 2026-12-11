"use client"

import { Button } from "@ui-sdk/react/button"
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { toast } from "@ui-sdk/react/toast"
import type { ReportResult } from "@/app/report-action"
import { inFilter, type Api, type Entry, type Label } from "@/lib/api"
import { readableDescription } from "@/lib/description"
import { defaultRange, periodOf, previousRange } from "@/lib/period"
import {
  dateKey,
  durationOf,
  formatDuration,
  rangeToInstants,
  rangeToInstantsIn,
  type DayRange,
} from "@/lib/time"
import { filterKey, serializeHistoryQuery, type HistoryQuery, type TodayData } from "@/lib/history-query"
import { EntryDialog, type EntryInput } from "./entry-dialog"
import { CollapseAllToggle, EntryList, useDayCollapse } from "./entry-list"
import { HistorySummary } from "./history-summary"
import { MailIcon } from "./icons"
import { PeriodPicker } from "./period-picker"
import { useTrackerStore } from "./timer-slot"
import { useNow } from "./use-now"
import { useTimeZone } from "./time-zone"
import { useTracker, type TrackerOptions } from "./use-tracker"


type Tracker = ReturnType<typeof useTracker>

// What the pages that list entries share: editing a row, deleting one with an Undo toast, and
// the dialog that adds a past entry by hand.
function useEntryEditing(tracker: Tracker) {
  const [adding, setAdding] = useState<EntryInput | null>(null)
  const byId = new Map(tracker.labels.map((label) => [label.id, label]))

  function addEntry() {
    const end = new Date()
    end.setSeconds(0, 0)
    setAdding({
      description: "",
      labelIds: [],
      startedAt: new Date(end.getTime() - 60 * 60 * 1000).toISOString(),
      endedAt: end.toISOString(),
    })
  }

  // Deletes at once, and Undo puts it back as it was, with the same id.
  function deleteEntry(entry: Entry) {
    tracker.deleteEntry(entry.id)
    const name = readableDescription(entry.description, byId).trim()
    toast(name ? `Deleted “${name}”` : "Deleted entry", {
      action: { label: "Undo", onAction: () => tracker.saveEntry(entry, true) },
    })
  }

  const listProps = {
    onSave: (entry: Entry) => tracker.saveEntry(entry, false),
    onDelete: deleteEntry,
    onCreateLabel: tracker.createLabel,
  }

  const dialogs = (
    <EntryDialog
      entry={adding}
      labels={tracker.labels}
      onClose={() => setAdding(null)}
      onSave={(draft) => tracker.saveEntry({ ...draft, id: crypto.randomUUID() }, true)}
      onCreateLabel={tracker.createLabel}
    />
  )

  return { addEntry, listProps, dialogs }
}

const loading = (
  <p role="status" className="text-(--ui-muted-foreground)">
    Loading entries…
  </p>
)

const noLabels: string[] = []

// Today's date in the page's zone, kept current past midnight. The server's, when it rendered the
// page, so the first render matches its HTML; null on the server without one, until the browser
// knows.
function useToday(timeZone: string | undefined, fromServer: string | undefined) {
  return useSyncExternalStore(
    (onChange) => {
      const interval = setInterval(onChange, 60_000)
      return () => clearInterval(interval)
    },
    () => dateKey(new Date(), timeZone),
    () => fromServer ?? null
  )
}

type TodayViewProps = {
  api: Api
  takeStartRequest?: () => string | null
} & Pick<TrackerOptions, "onWritesSettled"> & { initial?: TodayData }

// The Today page: how much was tracked today, the running timer counting with it, and today's
// entries. The timer itself is in the header. Past midnight it moves on to the new day.
function TodayView(props: TodayViewProps) {
  const timeZone = useTimeZone()
  const today = useToday(timeZone, props.initial?.today)
  if (today === null) return loading
  return <TodayList key={today} {...props} today={today} />
}

function TodayList({
  api,
  initial,
  onWritesSettled,
  takeStartRequest,
  today,
}: TodayViewProps & { today: string }) {
  const tracker = useTracker(api, { range: [today, today], labelIds: noLabels }, { initial, onWritesSettled })
  const editing = useEntryEditing(tracker)
  const { labels, running, filter } = tracker
  // The running timer heads the list when it started today, and counts in the total.
  const live = running && inFilter(running, filter) ? running : null
  const entries = tracker.entries ? (live ? [live, ...tracker.entries] : tracker.entries) : null
  const now = useNow(live !== null)
  const total = entries?.reduce((sum, entry) => sum + durationOf(entry, now), 0) ?? 0

  // Opened from the home page's play button or S: start, timed from the tap, through the header,
  // so its description takes focus as a Start pressed there would. Asked once the page knows
  // whether a timer already runs, which it keeps rather than replaces. Asked every time the page
  // is shown, not only the first: Next keeps a page you left mounted and hidden, and runs its
  // effects again when it's shown. The ask is taken once, so it can't start twice.
  const store = useTrackerStore()
  const loaded = tracker.entries !== null && tracker.runningKnown
  const startIfAsked = useEffectEvent(() => {
    const at = takeStartRequest?.()
    if (at && !store.get().running) store.requestStart(at)
  })
  useEffect(() => {
    if (loaded) startIfAsked()
  }, [loaded])

  return (
    <>
      <section aria-labelledby="today-heading" className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h1 id="today-heading" className="history-caption">
              Today
            </h1>
            <p className="history-total" aria-describedby="today-heading">
              {formatDuration(total)}
            </p>
          </div>
          <Button onClick={editing.addEntry}>Add entry</Button>
        </div>
        {entries === null ? (
          loading
        ) : entries.length > 0 ? (
          <TodayEntries entries={entries} labels={labels} listProps={editing.listProps} now={now} />
        ) : (
          <p className="text-(--ui-muted-foreground)">Nothing tracked today. Press Start to begin.</p>
        )}
      </section>
      {editing.dialogs}
    </>
  )
}

// Today's entries, one day of them, so the list has no day headers to collapse: just the rows.
function TodayEntries({
  entries,
  labels,
  listProps,
  now,
}: {
  entries: Entry[]
  labels: Label[]
  listProps: ReturnType<typeof useEntryEditing>["listProps"]
  now: number
}) {
  return (
    <EntryList entries={entries} labels={labels} {...listProps} now={now} singleDay />
  )
}

// What's left of this month's reports, after one was sent.
function reportsLeftText(left: number) {
  if (left === 0) return "That was the last one this month."
  return `${left} more ${left === 1 ? "report" : "reports"} this month.`
}

// Sends the signed-in user a report of the History the filters show. `query` is the filters as
// in the URL, and the zone and locale are the browser's, so the email reads like the page.
export type EmailReport = (query: string, timeZone: string, locale: string) => Promise<ReportResult>

type HistoryViewProps = {
  api: Api
  query: HistoryQuery
  onQueryChange: (query: HistoryQuery) => void
  onEmailReport?: EmailReport
} & TrackerOptions



// The History page: a period, how much was tracked in it against the one before, by day and by
// label, and its entries. Without dates in the URL it shows this week. Labels filter the list
// and the totals, but the time by label always lists them all, so another can be picked.
function HistoryView(props: HistoryViewProps) {
  const timeZone = useTimeZone()
  const today = useToday(timeZone, props.initial?.today)
  if (today === null) return loading
  return <HistoryPeriod {...props} today={today} />
}

function HistoryPeriod({
  api,
  query,
  onQueryChange,
  onEmailReport,
  initial,
  onWritesSettled,
  today,
}: HistoryViewProps & { today: string }) {
  const range = query.range ?? defaultRange(today)
  const { labelIds } = query
  const tracker = useTracker(api, { range, labelIds: noLabels }, { initial, onWritesSettled })
  const editing = useEntryEditing(tracker)
  const { labels, running, filter } = tracker
  const timeZone = useTimeZone()
  const { from, to } = timeZone ? rangeToInstantsIn(range, timeZone) : rangeToInstants(range)
  // The server read the previous period along with this one, so its entries fit when this did.
  const seededPrevious =
    initial?.filterKey === filterKey(from, to, []) ? initial.previous : undefined
  const previous = usePreviousEntries(api, range, timeZone, seededPrevious)
  // The running timer counts in the period it started in, and its time keeps counting.
  const live = running && inFilter(running, filter) ? running : null
  const all = tracker.entries ? (live ? [live, ...tracker.entries] : tracker.entries) : null
  const matches = (entry: Entry) =>
    labelIds.length === 0 || entry.labelIds.some((id) => labelIds.includes(id))
  const entries = all?.filter(matches) ?? null
  const now = useNow(live !== null)
  const collapse = useDayCollapse(entries)
  const before = previousRange(range)
  const previousFrom = (timeZone ? rangeToInstantsIn(before, timeZone) : rangeToInstants(before)).from

  // Set once this month's reports are used up, so the button says so instead of trying again.
  const [reportsUsedUp, setReportsUsedUp] = useState(false)

  // Each change builds on the one before, not on this render: an agent's steps, like Month then
  // Previous period, run back to back before the page renders between them.
  // Synced by value, not identity: the default week is a new array each render, and a render in
  // between, from something else, mustn't put back a range a step has already moved on from.
  const latest = useRef({ range, labelIds })
  const shownKey = `${range.join()}|${labelIds.join()}`
  useLayoutEffect(() => {
    latest.current = { range, labelIds }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey])
  const change = (next: { range: DayRange; labelIds: string[] }) => {
    latest.current = next
    onQueryChange(next)
  }
  const setRange = (next: DayRange | ((current: DayRange) => DayRange)) =>
    change({
      ...latest.current,
      range: typeof next === "function" ? next(latest.current.range) : next,
    })
  const toggleLabel = (id: string) => {
    const current = latest.current.labelIds
    change({
      ...latest.current,
      labelIds: current.includes(id) ? current.filter((other) => other !== id) : [...current, id],
    })
  }

  // A day pressed in the chart: open it in the list, go there, and light it up once it's in view,
  // so the eye lands on it. The light fades on its own; a press on another bar moves it there.
  function goToDay(day: string) {
    collapse.setDay(day, true)
    requestAnimationFrame(() => {
      const item = document.querySelector<HTMLElement>(`[data-day="${day}"]`)
      const trigger = item?.querySelector<HTMLElement>(".day-trigger")
      if (!item || !trigger) return
      trigger.scrollIntoView({ behavior: "smooth", block: "start" })
      trigger.focus({ preventScroll: true })
      highlight(item)
    })
  }

  // The button stays busy while it sends, and the toast says where it went, how many are left this
  // month, or what failed. The report covers the period on screen and its labels.
  async function emailReport() {
    if (!onEmailReport) return
    const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
    try {
      const result = await onEmailReport(
        serializeHistoryQuery({ range, labelIds }),
        zone,
        navigator.language
      )
      if (result.ok) {
        toast.success(`Report sent to ${result.to}`, {
          description: result.left === null ? undefined : reportsLeftText(result.left),
        })
        if (result.left === 0) setReportsUsedUp(true)
      } else {
        toast.error(result.error)
        if (result.limitReached) setReportsUsedUp(true)
      }
    } catch {
      toast.error("Couldn't send the report. Check your connection and try again.")
    }
  }

  const periodName = periodOf(range)
  const empty = labelIds.length
    ? "No entries with these labels in this period."
    : `Nothing tracked ${periodName ? `this ${periodName}` : "in these days"}.`

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">History</h1>
        <div className="flex items-center gap-2">
          {onEmailReport && entries?.length ? (
            // On phones only the icon shows, so the name is set to the same words as the text.
            <Button
              onClick={emailReport}
              aria-label="Email report"
              title={reportsUsedUp ? "No reports left this month" : "Email me this report"}
              disabled={reportsUsedUp}
              focusableWhenDisabled
            >
              <MailIcon />
              <span className="max-sm:hidden">Email report</span>
            </Button>
          ) : null}
          <Button onClick={editing.addEntry}>Add entry</Button>
        </div>
      </div>
      <PeriodPicker range={range} today={today} onRangeChange={setRange} />
      {all === null ? (
        loading
      ) : (
        <>
          <HistorySummary
            entries={all}
            previous={previous}
            labels={labels}
            range={range}
            from={from}
            previousFrom={previousFrom}
            today={today}
            timeZone={timeZone}
            now={now}
            labelIds={labelIds}
            onToggleLabel={toggleLabel}
            onClearLabels={() => change({ ...latest.current, labelIds: [] })}
            onPickDay={goToDay}
            onPickRange={setRange}
          />
          <section aria-labelledby="entries-heading" className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 id="entries-heading" className="text-base font-semibold">
                Entries
              </h2>
              {entries?.length ? <CollapseAllToggle collapse={collapse} /> : null}
            </div>
            {entries && entries.length > 0 ? (
              <EntryList
                entries={entries}
                labels={labels}
                {...editing.listProps}
                now={now}
                collapse={collapse}
              />
            ) : (
              <p className="text-(--ui-muted-foreground)">{empty}</p>
            )}
          </section>
        </>
      )}
      {editing.dialogs}
    </>
  )
}

// Lights a day up once a smooth scroll to it has stopped, or at once when it's already in view, by
// setting data-highlight, which the stylesheet animates and fades. Restarting it on a day still lit
// plays it again.
function highlight(item: HTMLElement) {
  for (const lit of document.querySelectorAll("[data-highlight]")) lit.removeAttribute("data-highlight")
  const light = () => {
    item.removeAttribute("data-highlight")
    // Read the layout so the removal lands before the attribute returns, which restarts it.
    void item.offsetWidth
    item.setAttribute("data-highlight", "")
    item.addEventListener("animationend", () => item.removeAttribute("data-highlight"), { once: true })
  }
  if (!("onscrollend" in window)) return void setTimeout(light, 400)
  const startY = window.scrollY
  let settled = false
  const done = () => {
    if (settled) return
    settled = true
    window.removeEventListener("scrollend", done)
    light()
  }
  window.addEventListener("scrollend", done, { once: true })
  // Already in place, or at the end of the page and on screen, nothing scrolls and scrollend
  // never comes.
  setTimeout(() => {
    if (!settled && window.scrollY === startY) done()
  }, 150)
  setTimeout(done, 1200)
}

// The previous period's entries, for the comparison: the server's to start with, when it read the
// same period, then read again when the period changes or the page comes back into view.
function usePreviousEntries(
  api: Api,
  range: DayRange,
  timeZone: string | undefined,
  seeded: Entry[] | undefined
) {
  const before = previousRange(range)
  const { from, to } = timeZone ? rangeToInstantsIn(before, timeZone) : rangeToInstants(before)
  const key = `${from}/${to}`
  const [state, setState] = useState<{ key: string; entries: Entry[] } | null>(() =>
    seeded ? { key, entries: seeded } : null
  )
  const startsSeeded = useRef(seeded !== undefined)
  useEffect(() => {
    let gone = false
    const read = () =>
      api.listEntries({ from, to, labelIds: [] }).then(
        (entries) => {
          if (!gone) setState({ key: `${from}/${to}`, entries })
        },
        () => {}
      )
    // The server's are fresh: they're read again only once the page comes back into view.
    if (!startsSeeded.current) void read()
    startsSeeded.current = false
    const onVisible = () => document.visibilityState === "visible" && void read()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      gone = true
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [api, from, to])
  return state?.key === key ? state.entries : null
}

export { HistoryView, TodayView }
