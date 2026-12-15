"use client"

import { Button } from "@ui-sdk/react/button"
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { toast } from "@ui-sdk/react/toast"
import type { ReportResult } from "@/app/report-action"
import { inFilter, type Api, type Entry, type Label } from "@/lib/api"
import { readableDescription } from "@/lib/description"
import { defaultRange, periodOf, previousRange, shiftRange } from "@/lib/period"
import {
  dateKey,
  durationOf,
  formatDuration,
  type DayRange,
} from "@/lib/time"
import { serializeHistoryQuery, type HistoryQuery, type TodayData } from "@/lib/history-query"
import { EntryDialog, type EntryInput } from "./entry-dialog"
import { CollapseAllToggle, EntryList, useDayCollapse } from "./entry-list"
import { HistorySummary } from "./history-summary"
import { MailIcon } from "./icons"
import { PeriodPicker } from "./period-picker"
import { Bar, HistorySkeleton, TodaySkeleton } from "./skeleton"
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

// While the entries load: said to screen readers, and shown as the page's shape in faint bars,
// sized from the loaded page, so it doesn't jump from a line of text to a full page.
const loadingStatus = (
  <p role="status" className="sr-only">
    Loading entries…
  </p>
)

const todayLoading = (
  <>
    {loadingStatus}
    <TodaySkeleton />
  </>
)

function HistoryEntriesLoading({ range, today }: { range?: DayRange; today?: string }) {
  return (
    <>
      {loadingStatus}
      <HistorySkeleton range={range} today={today} />
    </>
  )
}

// Each page's top, shared by the page and by what stands in for it before the browser knows the
// day, so the stand-in can't drift from the real one: the same rows, at the same size.

// Today's: its name over the day's total, and Add entry. Without a total yet, a faint bar keeps its
// line.
function TodayHeading({ total, onAddEntry }: { total: number | null; onAddEntry?: () => void }) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div>
        <h1 id="today-heading" className="history-caption">
          Today
        </h1>
        {total === null ? (
          <p className="history-total" aria-hidden="true">
            <Bar width="5ch" />
          </p>
        ) : (
          <p className="history-total" aria-describedby="today-heading">
            {formatDuration(total)}
          </p>
        )}
      </div>
      <Button onClick={onAddEntry} disabled={!onAddEntry}>
        Add entry
      </Button>
    </div>
  )
}

// History's: its name, and its buttons, Add entry last.
function HistoryHeading({ children, onAddEntry }: { children?: ReactNode; onAddEntry?: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <h1 className="text-lg font-semibold">History</h1>
      <div className="flex items-center gap-2">
        {children}
        <Button onClick={onAddEntry} disabled={!onAddEntry}>
          Add entry
        </Button>
      </div>
    </div>
  )
}

// What the server shows before the browser knows the day, until the page hydrates: the page's top
// as it will be, so nothing moves when the real one takes its place.
function TodayLoading() {
  return (
    <section aria-labelledby="today-heading" className="flex flex-col gap-4">
      <TodayHeading total={null} />
      {todayLoading}
    </section>
  )
}

// The period, when it's known, so the chart has its bars; before the URL is read, a week's.
function HistoryLoading({ range, today }: { range?: DayRange; today?: string }) {
  return (
    <>
      <HistoryHeading />
      {/* Week, Month and Year, and the arrows, as faint bars of their size. */}
      <div className="period-picker" aria-hidden="true">
        <span className="period-kind period-placeholder" />
        <span className="period-step period-placeholder" />
      </div>
      <HistoryEntriesLoading range={range} today={today} />
    </>
  )
}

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
  if (today === null) return <TodayLoading />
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
  // Before the browser paints the list, so it's never seen without the new timer's row, which
  // would push every other row down a moment later.
  useLayoutEffect(() => {
    if (loaded) startIfAsked()
  }, [loaded])

  return (
    <>
      <section aria-labelledby="today-heading" className="flex flex-col gap-4">
        <TodayHeading total={total} onAddEntry={editing.addEntry} />
        {entries === null ? (
          todayLoading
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
  if (today === null) return <HistoryLoading range={props.query.range ?? undefined} />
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
  // The period before is read with this one, for the comparison. Read ahead: the period after,
  // unless it's still to come, and the one before the comparison, which is the comparison of the
  // period the back arrow goes to. So either arrow usually shows its period at once, comparison
  // and all.
  const next = shiftRange(range, 1)
  const prefetch = [shiftRange(range, -2), ...(next[0] <= today ? [next] : [])]
  const tracker = useTracker(
    api,
    { range, labelIds: noLabels, compare: previousRange(range), prefetch },
    { initial, onWritesSettled }
  )
  const editing = useEntryEditing(tracker)
  const { labels, running } = tracker
  const timeZone = useTimeZone()

  // The period shown: the one picked once its entries are known. Until then, the last one shown,
  // dimmed and out of reach, so the page keeps its shape rather than jumping to a loading line and
  // back; never the picked period's title over another's numbers mixed in.
  const [lastShown, setLastShown] = useState(range)
  const ready = tracker.entries !== null && tracker.compared !== null
  if (ready && lastShown.join() !== range.join()) setLastShown(range)
  const fallback = !ready && tracker.entriesFor(lastShown) !== null ? lastShown : null
  const shown = fallback ?? range
  const busy = fallback !== null
  const filter = tracker.filterFor(shown)
  const { from } = filter
  const previous = busy ? tracker.entriesFor(previousRange(shown)) : tracker.compared
  const previousFrom = tracker.filterFor(previousRange(shown)).from!

  // The running timer counts in the period it started in, and its time keeps counting.
  const live = running && inFilter(running, filter) ? running : null
  const known = busy ? tracker.entriesFor(shown) : tracker.entries
  const all = known ? (live ? [live, ...known] : known) : null
  const matches = (entry: Entry) =>
    labelIds.length === 0 || entry.labelIds.some((id) => labelIds.includes(id))
  const entries = all?.filter(matches) ?? null
  const now = useNow(live !== null)
  const collapse = useDayCollapse(entries)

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

  const periodName = periodOf(shown)
  const empty = labelIds.length
    ? "No entries with these labels in this period."
    : `Nothing tracked ${periodName ? `this ${periodName}` : "in these days"}.`

  return (
    <>
      <HistoryHeading onAddEntry={editing.addEntry}>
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
      </HistoryHeading>
      <PeriodPicker range={range} today={today} onRangeChange={setRange} />
      {all === null ? (
        <HistoryEntriesLoading range={range} today={today} />
      ) : (
        // Dimmed while the period picked loads; inert, so nothing in another period is edited by
        // mistake. Its gap is the page's, so it lays out as if it weren't there.
        <div className="history-period" aria-busy={busy} data-busy={busy ? "" : undefined} inert={busy}>
          <HistorySummary
            entries={all}
            previous={previous}
            labels={labels}
            range={shown}
            from={from!}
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
        </div>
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

export { HistoryLoading, HistoryView, TodayLoading, TodayView }
