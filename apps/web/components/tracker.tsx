"use client"

import { Button } from "@ui-sdk/react/button"
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react"
import { toast } from "@ui-sdk/react/toast"
import type { ReportResult } from "@/app/report-action"
import { inFilter, type Api, type Entry } from "@/lib/api"
import { readableDescription } from "@/lib/description"
import { defaultRange, periodOf, previousRange } from "@/lib/period"
import {
  dateKey,
  keepRecentDays,
  rangeToInstants,
  rangeToInstantsIn,
  type DayRange,
} from "@/lib/time"
import { filterKey, serializeHistoryQuery, type HistoryQuery } from "@/lib/history-query"
import { EntryDialog, type EntryInput } from "./entry-dialog"
import { CollapseAllToggle, EntryList, useDayCollapse } from "./entry-list"
import { HistorySummary } from "./history-summary"
import { MailIcon } from "./icons"
import { PeriodPicker } from "./period-picker"
import { useKnownRunning, usePublishTimer, useTimerSlot } from "./timer-slot"
import { useNow } from "./use-now"
import { RECENT_DAYS } from "./recent-days"
import { useTimeZone } from "./time-zone"
import { useTracker, type TrackerOptions } from "./use-tracker"

export { RECENT_DAYS } from "./recent-days"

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

const recentQuery = { range: null, labelIds: [], days: RECENT_DAYS }

function TimerView({
  api,
  initialRecent,
  onWritesSettled,
  takeStartRequest,
}: { api: Api; takeStartRequest?: () => string | null } & Pick<
  TrackerOptions,
  "initialRecent" | "onWritesSettled"
>) {
  const knownRunning = useKnownRunning()
  const tracker = useTracker(api, recentQuery, { initialRecent, onWritesSettled, knownRunning })
  const timeZone = useTimeZone()
  const editing = useEntryEditing(tracker)
  const { labels, running } = tracker
  // The running timer heads the list, and its day is one of the recent days, so on Stop its row
  // simply becomes a finished one instead of the list growing a day.
  const entries =
    tracker.entries && running
      ? keepRecentDays([running, ...tracker.entries], RECENT_DAYS, timeZone)
      : tracker.entries
  const now = useNow(running !== null)
  const collapse = useDayCollapse(entries)
  usePublishTimer({
    ready: tracker.runningKnown,
    adopt: tracker.adoptRunning,
    running,
    labels,
    start: tracker.start,
    stop: tracker.stop,
    setDetails: tracker.setDetails,
    createLabel: tracker.createLabel,
  })

  // Opened from the home page's play button: start, timed from the tap, through the header, so
  // its description takes focus as a Start pressed there would. Asked once the page knows whether
  // a timer already runs, which it keeps rather than replaces.
  const slot = useTimerSlot()
  const loaded = tracker.entries !== null
  const asked = useRef(false)
  const startIfAsked = useEffectEvent(() => {
    const at = takeStartRequest?.()
    if (at && !running) slot?.requestStart(at)
  })
  useEffect(() => {
    if (!loaded || asked.current) return
    asked.current = true
    startIfAsked()
  }, [loaded])

  return (
    <>
      <section aria-labelledby="recent-heading" className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h1 id="recent-heading" className="text-lg font-semibold">
            Recent
          </h1>
          {entries?.length ? <CollapseAllToggle collapse={collapse} /> : null}
        </div>
        {entries === null ? (
          loading
        ) : entries.length > 0 ? (
          <EntryList
            entries={entries}
            labels={labels}
            {...editing.listProps}
            now={now}
            collapse={collapse}
          />
        ) : (
          <p className="text-(--ui-muted-foreground)">Nothing tracked yet. Press Start to begin.</p>
        )}
      </section>
      {editing.dialogs}
    </>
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

const noLabels: string[] = []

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
  const knownRunning = useKnownRunning()
  const tracker = useTracker(
    api,
    { range, labelIds: noLabels },
    { initial, onWritesSettled, knownRunning }
  )
  const editing = useEntryEditing(tracker)
  const { labels, running, filter } = tracker
  const timeZone = useTimeZone()
  usePublishTimer({
    ready: tracker.runningKnown,
    adopt: tracker.adoptRunning,
    running,
    labels,
    start: tracker.start,
    stop: tracker.stop,
    setDetails: tracker.setDetails,
    createLabel: tracker.createLabel,
  })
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

  const setRange = (next: DayRange) => onQueryChange({ ...query, range: next })
  const toggleLabel = (id: string) =>
    onQueryChange({
      ...query,
      labelIds: labelIds.includes(id) ? labelIds.filter((other) => other !== id) : [...labelIds, id],
    })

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
            onClearLabels={() => onQueryChange({ ...query, labelIds: [] })}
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

export { HistoryView, TimerView }
