"use client"

import type { Entry, Label } from "@/lib/api"
import {
  buckets,
  dayDate,
  inRange,
  periodOf,
  previousName,
  type Bucket,
} from "@/lib/period"
import { dateKey, durationOf, formatDuration, type DayRange } from "@/lib/time"
import { Button } from "@ui-sdk/react/button"
import { Toggle } from "@ui-sdk/react/toggle"
import { LabelDot } from "./label-picker"

type Props = {
  // Every entry of the period, the running one included when it's in it, whatever the label
  // filter: the labels list all of them, so another can be picked.
  entries: Entry[]
  // The previous period's, likewise, or null while they load.
  previous: Entry[] | null
  labels: Label[]
  range: DayRange
  // The instants the period and the previous one start at, for comparing like with like.
  from: string
  previousFrom: string
  today: string
  timeZone: string | undefined
  now: number
  labelIds: string[]
  onToggleLabel: (id: string) => void
  onClearLabels: () => void
  onPickDay: (day: string) => void
  onPickRange: (range: DayRange) => void
}

// The labels an entry counts toward: its own that still exist, or none, as [null]. An entry with
// several counts in full toward each, everywhere: in the list, its share, and its small chart.
function labelsOf(entry: Entry, known: Set<string>) {
  const ids = entry.labelIds.filter((id) => known.has(id))
  return ids.length > 0 ? ids : [null]
}

function totalsByLabel(entries: Entry[], known: Set<string>, duration: (entry: Entry) => number) {
  const totals = new Map<string | null, number>()
  for (const entry of entries) {
    const ms = duration(entry)
    for (const id of labelsOf(entry, known)) totals.set(id, (totals.get(id) ?? 0) + ms)
  }
  return totals
}

const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0)

// "▲ 3h 10m more than last week", or "Same as" when they're within a minute.
function changeText(current: number, before: number, name: string) {
  const diff = current - before
  if (before === 0 && current === 0) return null
  if (before === 0) return `Nothing tracked ${name}`
  if (Math.abs(diff) < 60_000) return `Same as ${name}`
  return `${diff > 0 ? "▲" : "▼"} ${formatDuration(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than ${name}`
}

// "+2h 10m", "−45m", or nothing when it hardly changed.
function shortChange(diff: number) {
  if (Math.abs(diff) < 60_000) return "–"
  return `${diff > 0 ? "+" : "−"}${formatDuration(Math.abs(diff))}`
}

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "narrow", timeZone: "UTC" })
const monthName = new Intl.DateTimeFormat(undefined, { month: "narrow", timeZone: "UTC" })
const longDay = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
})
const longMonth = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" })

// What sits under a bar: the weekday in a week, every seventh day's number in a longer span of
// days, and the month's initial in a year.
function bucketCaption(bucket: Bucket, index: number, count: number) {
  if (bucket.kind === "month") return monthName.format(dayDate(bucket.from))
  if (count <= 7) return weekday.format(dayDate(bucket.from))
  return index % 7 === 0 || index === count - 1 ? String(Number(bucket.from.slice(8))) : ""
}

// The top of the History page: how much was tracked in the period, against the one before, a bar
// per day (or month), and the time by label with the same comparison, each label with a small
// chart of its own. Pressing a label shows only its entries, and fills its time into the bars;
// pressing a day goes to it in the list.
//
// Nothing is split: an entry with several labels counts in full toward each, so a label on every
// entry fills every bar, and its small chart looks like the big one.
function HistorySummary({
  entries,
  previous,
  labels,
  range,
  from,
  previousFrom,
  today,
  timeZone,
  now,
  labelIds,
  onToggleLabel,
  onClearLabels,
  onPickDay,
  onPickRange,
}: Props) {
  const known = new Set(labels.map((label) => label.id))
  const byId = new Map(labels.map((label) => [label.id, label]))
  const duration = (entry: Entry) => durationOf(entry, now)

  // A period still going on is compared with the previous one up to the same point, so a
  // Wednesday isn't set against a whole week. A finished one is compared in full.
  const ongoing = inRange(today, range)
  const cut = Date.parse(previousFrom) + (now - Date.parse(from))
  const previousDuration = (entry: Entry) => {
    if (!ongoing) return durationOf(entry, now)
    const start = Date.parse(entry.startedAt)
    const end = Math.min(entry.endedAt ? Date.parse(entry.endedAt) : now, cut)
    return Math.max(0, end - start)
  }
  const name = previousName(range)
  const compareName = ongoing ? name.replace(/^last /, "this time last ") : name

  // The total, the comparison and the chart are of the labels picked, or everything.
  const matches = (entry: Entry) =>
    labelIds.length === 0 || entry.labelIds.some((id) => labelIds.includes(id))
  const shown = entries.filter(matches)
  const shownBefore = previous?.filter(matches) ?? null

  const current = totalsByLabel(entries, known, duration)
  // Nothing tracked before: each label's change would only repeat its time, so none is shown.
  const previousAny = previous?.some((entry) => previousDuration(entry) > 0) ?? false
  const before = previous && previousAny ? totalsByLabel(previous, known, previousDuration) : null
  const allTotal = sum(entries.map(duration))
  const total = sum(shown.map(duration))
  const previousTotal = shownBefore ? sum(shownBefore.map(previousDuration)) : 0
  const change = shownBefore ? changeText(total, previousTotal, compareName) : null

  const daysTracked = new Set(
    shown.filter((entry) => duration(entry) > 0).map((entry) => dateKey(new Date(entry.startedAt), timeZone))
  ).size

  // Labels by time, then the time without one. A label being filtered on stays listed even
  // without time, so it can be turned off.
  const rows = labels
    .filter((label) => (current.get(label.id) ?? 0) > 0 || labelIds.includes(label.id))
    .sort((a, b) => (current.get(b.id) ?? 0) - (current.get(a.id) ?? 0) || a.name.localeCompare(b.name))
  const unlabeled = current.get(null) ?? 0
  const previousUnlabeled = before?.get(null) ?? 0
  const multiLabel = entries.some((entry) => entry.labelIds.filter((id) => known.has(id)).length > 1)

  // The chart: each bucket's time, all of it, and the part of it the labels picked cover. Each
  // label's time in each bucket too, for its small chart, on the same scale as the big one.
  const bars = buckets(range).map((bucket) => {
    const byLabel = new Map<string | null, number>()
    let all = 0
    let picked = 0
    for (const entry of entries) {
      const day = dateKey(new Date(entry.startedAt), timeZone)
      if (!inRange(day, [bucket.from, bucket.to])) continue
      const ms = duration(entry)
      all += ms
      if (labelIds.length > 0 && matches(entry)) picked += ms
      for (const id of labelsOf(entry, known)) byLabel.set(id, (byLabel.get(id) ?? 0) + ms)
    }
    return { bucket, all, picked, byLabel }
  })
  const tallest = Math.max(1, ...bars.map((bar) => bar.all))
  // One label picked fills in its colour; several, the text's.
  const pickedColor = labelIds.length === 1 ? byId.get(labelIds[0])?.color : undefined
  const pickedNames = labelIds.map((id) => byId.get(id)?.name).filter(Boolean).join(" or ")
  const series = (id: string | null) => bars.map((bar) => bar.byLabel.get(id) ?? 0)
  const period = periodOf(range)

  return (
    <section aria-label="Summary" className="history-summary">
      <div className="history-totals">
        <div>
          <h2 className="history-caption">Tracked</h2>
          <p className="history-total">{formatDuration(total)}</p>
          {/* Kept a line tall while the previous period loads, so nothing below jumps: a plain
              space would collapse, a no-break one doesn't. */}
          <p className="history-change">{change ?? "\u00a0"}</p>
        </div>
        {daysTracked > 0 ? (
          <p className="history-days">
            {daysTracked} {daysTracked === 1 ? "day" : "days"}
            <br />
            {formatDuration(total / daysTracked)} a day
          </p>
        ) : null}
      </div>

      {allTotal > 0 ? (
        <ol
          aria-label={`Time by ${bars[0]?.bucket.kind ?? "day"}`}
          className="history-chart"
          data-count={bars.length}
          data-picking={labelIds.length > 0 ? "" : undefined}
        >
          {bars.map(({ bucket, all, picked }, index) => {
            const future = bucket.from > today
            const named =
              bucket.kind === "month" ? longMonth.format(dayDate(bucket.from)) : longDay.format(dayDate(bucket.from))
            // The day's whole time, in grey, with the labels picked filling their part from the
            // bottom.
            const bar = (
              <span className="history-bar" style={{ height: `${(all / tallest) * 100}%` }}>
                {labelIds.length > 0 ? (
                  <span
                    className="history-bar-part"
                    data-picked=""
                    style={{ height: `${all > 0 ? (picked / all) * 100 : 0}%`, backgroundColor: pickedColor }}
                  />
                ) : null}
              </span>
            )
            const time =
              labelIds.length > 0 ? `${formatDuration(all)}, ${pickedNames} ${formatDuration(picked)}` : formatDuration(all)
            const caption = (
              <span className="history-bar-caption" aria-hidden="true">
                {bucketCaption(bucket, index, bars.length)}
              </span>
            )
            return (
              <li
                key={bucket.key}
                className="history-chart-item"
                data-today={bucket.kind === "day" && bucket.from === today ? "" : undefined}
                data-future={future ? "" : undefined}
              >
                {all > 0 ? (
                  <Button
                    className="history-bar-button"
                    aria-label={`${named}: ${time}`}
                    title={`${named} · ${time}`}
                    onClick={() =>
                      bucket.kind === "month"
                        ? onPickRange([bucket.from, bucket.to])
                        : onPickDay(bucket.from)
                    }
                  >
                    {bar}
                    {caption}
                  </Button>
                ) : (
                  <span className="history-bar-button" aria-label={`${named}: nothing tracked`} role="img">
                    {bar}
                    {caption}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      ) : null}

      {rows.length > 0 ? (
        <div className="history-labels">
          <div className="history-labels-head">
            <h2 className="history-caption">
              By label
              {before ? <span className="history-caption-aside"> · vs {compareName}</span> : null}
            </h2>
            {labelIds.length > 0 ? (
              <Button className="history-clear" onClick={onClearLabels}>
                Show all
              </Button>
            ) : null}
          </div>
          <ul aria-label="Time by label" className="history-label-list">
            {rows.map((label) => {
              const ms = current.get(label.id) ?? 0
              const was = before?.get(label.id) ?? 0
              const on = labelIds.includes(label.id)
              return (
                <li key={label.id}>
                  <Toggle
                    className="history-label"
                    pressed={on}
                    onPressedChange={() => onToggleLabel(label.id)}
                    // Named by what it does, so it's told apart from the rows' buttons, which
                    // mention the same label: "Only Client A", not the bare name.
                    aria-label={`Only ${label.name}: ${formatDuration(ms)}`}
                    data-dimmed={labelIds.length > 0 && !on ? "" : undefined}
                    title={on ? `Stop showing only ${label.name}` : `Show only ${label.name}`}
                  >
                    <LabelRow
                      name={label.name}
                      color={label.color}
                      ms={ms}
                      was={before ? was : null}
                      total={allTotal}
                      series={series(label.id)}
                      tallest={tallest}
                    />
                  </Toggle>
                </li>
              )
            })}
            {unlabeled > 0 || previousUnlabeled > 0 ? (
              <li
                className="history-label"
                data-unlabeled=""
                data-dimmed={labelIds.length > 0 ? "" : undefined}
              >
                <LabelRow
                  name="No label"
                  color={null}
                  ms={unlabeled}
                  was={before ? previousUnlabeled : null}
                  total={allTotal}
                  series={series(null)}
                  tallest={tallest}
                />
              </li>
            ) : null}
          </ul>
          {multiLabel ? (
            <p className="history-note">
              An entry with several labels counts toward each of them, so the shares can add up to
              more than {period ? "the total" : "100%"}.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

// A label's line: its name, time and share, its change from the period before, and under them
// its time in each day (or month) of the period, as a small chart on the big chart's scale.
function LabelRow({
  name,
  color,
  ms,
  was,
  total,
  series,
  tallest,
}: {
  name: string
  color: string | null
  ms: number
  was: number | null
  total: number
  series: number[]
  tallest: number
}) {
  const share = total > 0 ? Math.round((ms / total) * 100) : 0
  return (
    <>
      <span className="history-label-name">
        {color ? (
          <LabelDot color={color} />
        ) : (
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full border border-current" />
        )}
        <span className="truncate">{name}</span>
      </span>
      <span className="history-label-time">{formatDuration(ms)}</span>
      <span className="history-label-share">{share}%</span>
      <span className="history-label-spark" aria-hidden="true" data-count={series.length}>
        {series.map((value, index) => (
          <span
            key={index}
            data-empty={value === 0 ? "" : undefined}
            style={{
              height: value > 0 ? `${(value / tallest) * 100}%` : undefined,
              backgroundColor: value > 0 ? (color ?? undefined) : undefined,
            }}
          />
        ))}
      </span>
      {was !== null ? (
        <span className="history-label-change" aria-label={`${shortChange(ms - was)} compared with before`}>
          {shortChange(ms - was)}
        </span>
      ) : (
        <span className="history-label-change" aria-hidden="true" />
      )}
    </>
  )
}

export { HistorySummary }
