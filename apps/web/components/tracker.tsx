"use client"

import { Button } from "@ui-sdk/react/button"
import { useState } from "react"
import { toast } from "@ui-sdk/react/toast"
import type { ReportResult } from "@/app/report-action"
import { inFilter, type Api, type Entry } from "@/lib/api"
import { readableDescription } from "@/lib/description"
import { keepRecentDays } from "@/lib/time"
import { serializeHistoryQuery, type HistoryQuery } from "@/lib/history-query"
import { EntryDialog, type EntryInput } from "./entry-dialog"
import { CollapseAllToggle, EntryList, useDayCollapse } from "./entry-list"
import { Filters } from "./filters"
import { MailIcon } from "./icons"
import { Summary } from "./summary"
import { TimerBar } from "./timer-bar"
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
  const tracker = useTracker(api, recentQuery, { initialRecent, onWritesSettled })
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

  return (
    <>
      <TimerBar
        loaded={tracker.entries !== null}
        takeStartRequest={takeStartRequest}
        running={running}
        labels={labels}
        onStart={tracker.start}
        onStop={tracker.stop}
        onUpdate={tracker.setDetails}
        onCreateLabel={tracker.createLabel}
      />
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
          <p className="text-(--ui-muted-foreground)">Nothing tracked yet. Press start to begin.</p>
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

function HistoryView({
  api,
  query,
  onQueryChange,
  onEmailReport,
  initial,
  onWritesSettled,
}: HistoryViewProps) {
  const tracker = useTracker(api, query, { initial, onWritesSettled })
  const editing = useEntryEditing(tracker)
  const { labels, running, filter } = tracker
  const filtered = query.range !== null || query.labelIds.length > 0
  // The running timer joins the list when it matches the filters, and its time keeps counting.
  const live = running && inFilter(running, filter) ? running : null
  const entries = tracker.entries && live ? [live, ...tracker.entries] : tracker.entries
  const now = useNow(live !== null)
  const collapse = useDayCollapse(entries)
  const timeZone = useTimeZone()

  // Set once this month's reports are used up, so the button says so instead of trying again.
  const [reportsUsedUp, setReportsUsedUp] = useState(false)

  // The button stays busy while it sends, and the toast says where it went, how many are left this
  // month, or what failed.
  async function emailReport() {
    if (!onEmailReport) return
    const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
    try {
      const result = await onEmailReport(serializeHistoryQuery(query), zone, navigator.language)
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

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">History</h1>
        <div className="flex items-center gap-2">
          {entries?.length ? <CollapseAllToggle collapse={collapse} /> : null}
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
      <Filters
        labels={labels}
        range={query.range}
        labelIds={query.labelIds}
        onRangeChange={(range) => onQueryChange({ ...query, range })}
        onLabelIdsChange={(labelIds) => onQueryChange({ ...query, labelIds })}
      />
      {entries === null ? (
        loading
      ) : (
        <>
          <Summary entries={entries} labels={labels} now={now} />
          {entries.length > 0 ? (
            <EntryList
            entries={entries}
            labels={labels}
            {...editing.listProps}
            now={now}
            collapse={collapse}
          />
          ) : (
            <p className="text-(--ui-muted-foreground)">
              {filtered ? "No entries match these filters." : "Nothing tracked yet."}
            </p>
          )}
        </>
      )}
      {editing.dialogs}
    </>
  )
}

export { HistoryView, TimerView }
