import type { Entry, Label } from "./api"

// How many reports a user can email a month, for messages and the account menu: the database
// enforces it, in claim_report_send.
export const REPORTS_PER_MONTH = 5

// When this month's reports start over: the 1st of next month. A month is a calendar month in
// UTC, as the database counts it.
export function reportsResetOn(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
}
import { readableDescription } from "./description"
import { dateKey, durationOf, formatDuration, type DayRange } from "./time"

// What a History report shows: the entries the page's filters match, with their totals, grouped by
// day like the list. The running timer counts up to `now`, as it does on the page.
export type ReportInput = {
  entries: Entry[]
  labels: Label[]
  range: DayRange | null
  labelIds: string[]
  timeZone: string
  locale: string
  now: number
  // The time tracked in the period before, with the same labels, and what it's called, like
  // "last week", for a line comparing the two. Left out, there's no comparison.
  previous?: { total: number; name: string }
}

// Past this many rows the email lists no more, so it stays under what mail apps show in full
// (Gmail clips messages over about 100 KB). The totals still count every entry.
export const REPORT_ROW_LIMIT = 300

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

// A day key as a date at noon UTC, so formatting it in UTC gives that day whatever the zone.
const dayDate = (key: string) => new Date(`${key}T12:00:00Z`)

function formats(locale: string, timeZone: string) {
  const make = (options: Intl.DateTimeFormatOptions, zone = timeZone) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: zone })
  return {
    day: make({ weekday: "long", month: "long", day: "numeric", year: "numeric" }, "UTC"),
    rangeDay: make({ month: "short", day: "numeric", year: "numeric" }, "UTC"),
    time: make({ hour: "2-digit", minute: "2-digit" }),
  }
}

// The period the report covers, as its title says it: a day, a span of days, or all time.
export function reportPeriod(range: DayRange | null, locale: string) {
  if (!range) return "All time"
  const format = formats(locale, "UTC").rangeDay
  const [from, to] = range.map(dayDate)
  return range[0] === range[1] ? format.format(from) : format.formatRange(from, to)
}

// "▲ 3h 10m more than last week", like the page says it.
export function comparison(total: number, previous: { total: number; name: string }) {
  const diff = total - previous.total
  if (previous.total === 0) return total === 0 ? null : `Nothing tracked ${previous.name}`
  if (Math.abs(diff) < 60_000) return `Same as ${previous.name}`
  return `${diff > 0 ? "▲" : "▼"} ${formatDuration(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than ${previous.name}`
}

export function buildReport({ entries, labels, range, labelIds, timeZone, locale, now, previous }: ReportInput) {
  const byId = new Map(labels.map((label) => [label.id, label]))
  const format = formats(locale, timeZone)
  const period = reportPeriod(range, locale)
  const filterNames = labelIds.flatMap((id) => byId.get(id)?.name ?? [])
  const total = entries.reduce((sum, entry) => sum + durationOf(entry, now), 0)

  // Like the page's summary: an entry with several labels counts toward each.
  const perLabel = labels
    .map((label) => ({
      label,
      total: entries
        .filter((entry) => entry.labelIds.includes(label.id))
        .reduce((sum, entry) => sum + durationOf(entry, now), 0),
    }))
    .filter((row) => row.total > 0)
    .sort((a, b) => b.total - a.total)
  const unlabeled = entries
    .filter((entry) => entry.labelIds.length === 0)
    .reduce((sum, entry) => sum + durationOf(entry, now), 0)

  const shown = entries.slice(0, REPORT_ROW_LIMIT)
  const days = new Map<string, Entry[]>()
  for (const entry of shown) {
    const key = dateKey(new Date(entry.startedAt), timeZone)
    days.set(key, [...(days.get(key) ?? []), entry])
  }
  // A day's total counts all its entries, even ones past the row limit.
  const dayTotal = (key: string) =>
    entries
      .filter((entry) => dateKey(new Date(entry.startedAt), timeZone) === key)
      .reduce((sum, entry) => sum + durationOf(entry, now), 0)
  const hidden = entries.length - shown.length

  const describe = (entry: Entry) =>
    readableDescription(entry.description, byId).trim() || "No description"
  const times = (entry: Entry) =>
    `${format.time.format(new Date(entry.startedAt))} – ${
      entry.endedAt ? format.time.format(new Date(entry.endedAt)) : "now"
    }`
  const count = `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`
  const compared = previous ? comparison(total, previous) : null
  const subject = `Your contatempo report: ${period}`

  // Plain text, for mail apps that don't show HTML.
  const text = [
    `contatempo report: ${period}`,
    filterNames.length > 0 ? `Labels: ${filterNames.join(", ")}` : null,
    "",
    `Total tracked: ${formatDuration(total)} (${count})`,
    compared,
    // Time by label only says something once some of it is labelled; all "No label" would just
    // repeat the total.
    ...(perLabel.length > 0
      ? [
          "",
          "By label:",
          ...perLabel.map(({ label, total }) => `  ${label.name}: ${formatDuration(total)}`),
          ...(unlabeled > 0 ? [`  No label: ${formatDuration(unlabeled)}`] : []),
        ]
      : []),
    ...[...days].flatMap(([key, dayEntries]) => [
      "",
      `${format.day.format(dayDate(key))} (${formatDuration(dayTotal(key))})`,
      ...dayEntries.map(
        (entry) => `  ${times(entry)}  ${formatDuration(durationOf(entry, now))}  ${describe(entry)}`
      ),
    ]),
    ...(hidden > 0 ? ["", `…and ${hidden} more ${hidden === 1 ? "entry" : "entries"}, counted in the totals.`] : []),
    ...(entries.length === 0 ? ["", "No entries match these filters."] : []),
  ]
    .filter((line) => line !== null)
    .join("\n")

  // Email clients ignore stylesheets, so every style is inline, and layout is tables.
  const muted = "color:#6b7280"
  const cell = "padding:8px 0;border-bottom:1px solid #e5e7eb;vertical-align:top"
  const dot = (color: string | null) =>
    `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:8px;${
      color ? `background:${escapeHtml(color)}` : "border:1px solid #9ca3af"
    }"></span>`
  const descriptionHtml = (entry: Entry) => {
    const plain = readableDescription(entry.description, byId).trim()
    if (!plain) return `<span style="${muted}">No description</span>`
    return escapeHtml(plain)
  }

  // Shown only when some time is labelled, like the text above.
  const labelRows =
    perLabel.length > 0
      ? [
          ...perLabel.map(({ label, total }) => [dot(label.color) + escapeHtml(label.name), total] as const),
          ...(unlabeled > 0 ? [[`${dot(null)}<span style="${muted}">No label</span>`, unlabeled] as const] : []),
        ]
      : []
  const bar = labelRows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-radius:4px;overflow:hidden;margin:16px 0 8px"><tr>${[
        ...perLabel.map(({ label, total: part }) => [label.color, part] as const),
        ...(unlabeled > 0 ? [["#d1d5db", unlabeled] as const] : []),
      ]
        .map(
          ([color, part]) =>
            `<td style="height:8px;background:${escapeHtml(color)};width:${((part / Math.max(1, perLabel.reduce((sum, row) => sum + row.total, 0) + unlabeled)) * 100).toFixed(2)}%"></td>`
        )
        .join("")}</tr></table>`
    : ""

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;font-size:14px;line-height:1.5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px">
<tr><td style="padding:24px">
<p style="margin:0;font-weight:600;font-size:16px">contatempo</p>
<h1 style="margin:4px 0 0;font-size:22px;font-weight:600">${escapeHtml(period)}</h1>
${filterNames.length > 0 ? `<p style="margin:4px 0 0;${muted}">Labels: ${escapeHtml(filterNames.join(", "))}</p>` : ""}
<p style="margin:20px 0 0;${muted}">Total tracked</p>
<p style="margin:0;font-size:28px;font-weight:600">${formatDuration(total)}</p>
<p style="margin:0;${muted}">${count}${compared ? ` · ${escapeHtml(compared)}` : ""}</p>
${bar}
${
  labelRows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${labelRows
        .map(
          ([name, part]) =>
            `<tr><td style="padding:2px 0">${name}</td><td align="right" style="padding:2px 0;white-space:nowrap">${formatDuration(part)}</td></tr>`
        )
        .join("")}</table>`
    : ""
}
${[...days]
  .map(
    ([key, dayEntries]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px">
<tr><td style="padding-bottom:4px;font-weight:600">${escapeHtml(format.day.format(dayDate(key)))}</td><td align="right" style="padding-bottom:4px;${muted};white-space:nowrap">${formatDuration(dayTotal(key))}</td></tr>
${dayEntries
  .map(
    (entry) => `<tr><td style="${cell}"><span style="${muted};white-space:nowrap">${escapeHtml(times(entry))}</span><br>${descriptionHtml(entry)}</td><td align="right" style="${cell};font-weight:600;white-space:nowrap;padding-left:12px">${formatDuration(durationOf(entry, now))}</td></tr>`
  )
  .join("\n")}
</table>`
  )
  .join("\n")}
${hidden > 0 ? `<p style="margin:16px 0 0;${muted}">…and ${hidden} more ${hidden === 1 ? "entry" : "entries"}, counted in the totals.</p>` : ""}
${entries.length === 0 ? `<p style="margin:24px 0 0;${muted}">No entries match these filters.</p>` : ""}
</td></tr>
</table>
<p style="text-align:center;margin:16px 0 0;font-size:12px;${muted}">You asked for this report from your contatempo History.</p>
</body>
</html>`

  return { subject, text, html }
}
