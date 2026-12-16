"use client"

import type { Entry, Label } from "@/lib/api"
import {
  buckets,
  dayDate,
  inRange,
  periodOf,
  periodRange,
  previousName,
  type Bucket,
} from "@/lib/period"
import { dateKey, durationOf, formatDuration, type DayRange } from "@/lib/time"
import { Button } from "@ui-sdk/react/button"
import { Toggle } from "@ui-sdk/react/toggle"
import Link from "next/link"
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
// several counts in full toward each, in the list and in the chart's lanes alike.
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

// How many labels get a lane in each bar: four where bars are wide, a week's or a year's, and one
// in a month's thirty, where more would be slivers.
const laneCount = (bars: number) => (bars <= 12 ? 4 : 1)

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
const longDays = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", timeZone: "UTC" })
const shortDays = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" })
const dayNumber = (key: string) => String(Number(key.slice(8)))

// What sits under a bar: the weekday in a week, the day's number in two weeks of days, the week's
// days, like "7–13", in a month, the first day's date where a week of a longer span starts a
// month, and the month's initial in a year.
function bucketCaption(bucket: Bucket, index: number, count: number) {
  if (bucket.kind === "month") return monthName.format(dayDate(bucket.from))
  if (bucket.kind === "week") {
    if (count > 6) return index === 0 || bucket.from.slice(8) <= "07" ? shortDays.format(dayDate(bucket.from)) : ""
    return bucket.from === bucket.to ? dayNumber(bucket.from) : `${dayNumber(bucket.from)}–${dayNumber(bucket.to)}`
  }
  if (count <= 7) return weekday.format(dayDate(bucket.from))
  return dayNumber(bucket.from)
}

// A bar's name: the day, the week's days, or the month.
function bucketName(bucket: Bucket) {
  if (bucket.kind === "month") return longMonth.format(dayDate(bucket.from))
  if (bucket.kind === "week") return longDays.formatRange(dayDate(bucket.from), dayDate(bucket.to))
  return longDay.format(dayDate(bucket.from))
}

// The top of the History page: how much was tracked in the period, against the one before, a bar
// per day (or month), and the time by label with the same comparison. Pressing a label shows only
// its entries; pressing a day goes to it in the list.
//
// Each bar is the day's time, as a faint box, with a lane in it for each of the top labels, side
// by side, at their full time: nothing is split, so a label on every entry fills its lane to the
// top of the box, as the list says it covers all the time.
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
  const scale = Math.max(1, ...current.values(), ...(before ? before.values() : []))
  const multiLabel = entries.some((entry) => entry.labelIds.filter((id) => known.has(id)).length > 1)

  // The chart: each bucket's time, of the labels picked or all, and each label's in it, in full.
  const bars = buckets(range).map((bucket) => {
    const parts = new Map<string | null, number>()
    let total = 0
    for (const entry of shown) {
      const day = dateKey(new Date(entry.startedAt), timeZone)
      if (!inRange(day, [bucket.from, bucket.to])) continue
      const ms = duration(entry)
      total += ms
      for (const id of labelsOf(entry, known)) parts.set(id, (parts.get(id) ?? 0) + ms)
    }
    return { bucket, parts, total }
  })
  const tallest = Math.max(1, ...bars.map((bar) => bar.total))
  // The lanes: the labels picked, or the ones with the most time, as the list orders them.
  const laneLabels = (labelIds.length > 0 ? rows.filter((label) => labelIds.includes(label.id)) : rows)
    .filter((label) => bars.some((bar) => (bar.parts.get(label.id) ?? 0) > 0))
    .slice(0, laneCount(bars.length))
  const period = periodOf(range)

  return (
    <section aria-label="Summary" className="history-summary">
      <div className="history-totals">
        <div>
          <h2 className="history-caption">Tracked</h2>
          <p className="history-total">{formatDuration(total)}</p>
        </div>
        {daysTracked > 0 ? (
          <p className="history-days">
            {daysTracked} {daysTracked === 1 ? "day" : "days"}
            <br />
            {formatDuration(total / daysTracked)} a day
          </p>
        ) : null}
        {/* Kept a line tall while the previous period loads, so nothing below jumps: a plain
            space would collapse, a no-break one doesn't. */}
        <p className="history-change">{change ?? "\u00a0"}</p>
      </div>

      {total > 0 ? (
        <ol
          aria-label={`Time by ${bars[0]?.bucket.kind ?? "day"}`}
          className="history-chart"
          data-count={bars.length}
          data-kind={bars[0]?.bucket.kind}
        >
          {bars.map(({ bucket, parts, total: barTotal }, index) => {
            const future = bucket.from > today
            const named = bucketName(bucket)
            // The day's box, its lanes' heights a share of it: a lane at the top is a label on
            // all of the day's time.
            const bar = (
              <span className="history-bar" style={{ height: `${(barTotal / tallest) * 100}%` }}>
                {barTotal > 0
                  ? laneLabels.map((label, lane) => {
                      const ms = parts.get(label.id) ?? 0
                      return (
                        <span
                          key={lane}
                          className="history-bar-lane"
                          data-empty={ms === 0 ? "" : undefined}
                          style={{ height: `${(ms / barTotal) * 100}%`, backgroundColor: label.color }}
                        />
                      )
                    })
                  : null}
              </span>
            )
            const laneTimes = laneLabels
              .flatMap((label) => {
                const ms = parts.get(label.id) ?? 0
                return ms > 0 ? [`${label.name} ${formatDuration(ms)}`] : []
              })
              .join(", ")
            const time = laneTimes ? `${formatDuration(barTotal)}; ${laneTimes}` : formatDuration(barTotal)
            const caption = (
              <span className="history-bar-caption" aria-hidden="true">
                {bucketCaption(bucket, index, bars.length)}
              </span>
            )
            return (
              // Keyed by place, as the lanes, the key and the label rows are: a new period, or a
              // new order, fills the same boxes rather than moving them about, which reads as a
              // layout shift once the new period took a moment to load.
              <li
                key={index}
                className="history-chart-item"
                data-today={bucket.kind !== "month" && inRange(today, [bucket.from, bucket.to]) ? "" : undefined}
                data-future={future ? "" : undefined}
              >
                {barTotal > 0 ? (
                  <Button
                    className="history-bar-button"
                    aria-label={`${named}: ${time}`}
                    title={`${named} · ${time}`}
                    // A day opens in the list; a week or a month becomes the period shown, the
                    // whole of it, though the bar may show only the part in this one.
                    onClick={() =>
                      bucket.kind === "month"
                        ? onPickRange(periodRange("month", bucket.from))
                        : bucket.kind === "week"
                          ? onPickRange(periodRange("week", bucket.from))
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
      {total > 0 && laneLabels.length > 0 ? (
        // Which lane is which; the list below names them all, so it's for the eye only.
        <p className="history-lanes-key" aria-hidden="true">
          {laneLabels.map((label, lane) => (
            <span key={lane}>
              <LabelDot color={label.color} />
              {label.name}
            </span>
          ))}
        </p>
      ) : null}

      {rows.length > 0 ? (
        <div className="history-labels">
          <div className="history-labels-head">
            <h2 className="history-caption">
              By label
              {before ? <span className="history-caption-aside"> · vs {compareName}</span> : null}
            </h2>
            <div className="history-labels-actions">
              {labelIds.length > 0 ? (
                <Button className="history-clear" onClick={onClearLabels}>
                  Show all
                </Button>
              ) : null}
              {/* Where the labels are renamed, recolored and deleted, also in the account menu. */}
              <Button
                className="history-clear history-manage"
                render={<Link href="/labels" prefetch />}
                aria-label="Manage labels"
              >
                Manage
              </Button>
            </div>
          </div>
          <ul aria-label="Time by label" className="history-label-list">
            {rows.map((label, row) => {
              const ms = current.get(label.id) ?? 0
              const was = before?.get(label.id) ?? 0
              const on = labelIds.includes(label.id)
              return (
                <li key={row}>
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
                      scale={scale}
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
                  scale={scale}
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

// A label's line: its name, time and share, then its time as a bar with the previous period's
// fainter under it, and the change. Without the previous period's, like while it loads, their
// places are kept empty, so the line doesn't grow when it comes.
function LabelRow({
  name,
  color,
  ms,
  was,
  total,
  scale,
}: {
  name: string
  color: string | null
  ms: number
  was: number | null
  total: number
  scale: number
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
      <span className="history-label-bars" aria-hidden="true">
        <span className="history-label-bar" style={{ width: `${(ms / scale) * 100}%`, backgroundColor: color ?? undefined }} />
        <span
          className="history-label-bar"
          data-previous=""
          data-empty={was === null ? "" : undefined}
          style={{ width: `${((was ?? 0) / scale) * 100}%`, backgroundColor: color ?? undefined }}
        />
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
