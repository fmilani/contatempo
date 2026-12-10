import { expect, test } from "bun:test"
import type { Entry, Label } from "@/lib/api"
import { buildReport, REPORT_ROW_LIMIT, reportPeriod } from "@/lib/report"

const work: Label = { id: "work", name: "Work", color: "#2563eb" }
const admin: Label = { id: "admin", name: "Admin", color: "#16a34a" }

const entry = (id: string, description: string, labelIds: string[], start: string, end: string | null): Entry => ({
  id,
  description,
  labelIds,
  startedAt: start,
  endedAt: end,
})

// 9:00–10:30 and 23:30–00:15 São Paulo time on Nov 10, a label in the text, and one running entry.
const entries: Entry[] = [
  entry("e3", "Live #<label:work>", ["work"], "2026-11-11T13:00:00Z", null),
  entry("e2", "Late <b>call</b> #<label:admin>", ["admin"], "2026-11-11T02:30:00Z", "2026-11-11T03:15:00Z"),
  entry("e1", "Write report #<label:work>", ["work"], "2026-11-10T12:00:00Z", "2026-11-10T13:30:00Z"),
]

// Intl puts thin spaces around a range's dash; compare words, not which space.
const spaces = (text: string) => text.replace(/\s/g, " ")

const base = {
  entries,
  labels: [admin, work],
  range: ["2026-11-10", "2026-11-11"] as [string, string],
  labelIds: [],
  timeZone: "America/Sao_Paulo",
  locale: "en-US",
  now: Date.parse("2026-11-11T13:20:00Z"),
}

test("the report groups entries into the user's days and totals them, running time up to now", () => {
  const { subject, text } = buildReport(base)
  expect(spaces(subject)).toBe("Your contatempo report: Nov 10 – 11, 2026")
  // 1h 30m + 45m + 20m running.
  expect(text).toContain("Total tracked: 2h 35m (3 entries)")
  expect(text).toContain("Work: 1h 50m")
  expect(text).toContain("Admin: 45m")
  // 23:30 in São Paulo is still the 10th, though it's the 11th in UTC.
  expect(text).toContain("Tuesday, November 10, 2026 (2h 15m)")
  expect(text).toContain("Wednesday, November 11, 2026 (20m)")
  expect(text).toMatch(/11:30 PM – 12:15 AM\s+45m\s+Late <b>call<\/b> #Admin/)
  expect(text).toMatch(/10:00 AM – now\s+20m\s+Live #Work/)
})

test("the HTML escapes what users typed and names the labels", () => {
  const { html } = buildReport(base)
  expect(html).toContain("Late &#60;b&#62;call&#60;/b&#62; #Admin")
  expect(html).not.toContain("<b>call</b>")
  expect(html).toContain("Write report #Work")
})

test("the label filter is named, and an empty report says so", () => {
  const { text, html } = buildReport({ ...base, entries: [], labelIds: ["work"] })
  expect(text).toContain("Labels: Work")
  expect(text).toContain("Total tracked: 0s (0 entries)")
  expect(html).toContain("No entries match these filters.")
})

test("past the row limit, the rest are counted in the totals but not listed", () => {
  const many = Array.from({ length: REPORT_ROW_LIMIT + 2 }, (_, index) =>
    entry(`m${index}`, `Task ${index}`, [], new Date(Date.UTC(2026, 10, 10, 12) - index * 60_000).toISOString(), new Date(Date.UTC(2026, 10, 10, 12) - index * 60_000 + 60_000).toISOString())
  )
  const { text } = buildReport({ ...base, entries: many })
  expect(text).toContain(`(${REPORT_ROW_LIMIT + 2} entries)`)
  expect(text).toContain("…and 2 more entries, counted in the totals.")
  expect(text).not.toContain(`Task ${REPORT_ROW_LIMIT + 1}`)
})

test("the period reads as all time, one day, or a span", () => {
  expect(reportPeriod(null, "en-US")).toBe("All time")
  expect(reportPeriod(["2026-11-10", "2026-11-10"], "en-US")).toBe("Nov 10, 2026")
  expect(spaces(reportPeriod(["2026-10-30", "2026-11-02"], "en-US"))).toBe("Oct 30 – Nov 2, 2026")
})

test("with no labelled time, the report leaves out the time by label", () => {
  const unlabeled = [entry("u1", "Errands", [], "2026-11-10T12:00:00Z", "2026-11-10T13:00:00Z")]
  const { text, html } = buildReport({ ...base, entries: unlabeled })
  expect(text).toContain("Total tracked: 1h 00m (1 entry)")
  expect(text).not.toContain("By label")
  expect(text).not.toContain("No label")
  expect(html).not.toContain("No label")
  expect(html).not.toContain("height:8px")
})

test("with some labelled time, unlabelled time still shows as No label", () => {
  const mixed = [
    entry("l1", "Deep work #<label:work>", ["work"], "2026-11-10T12:00:00Z", "2026-11-10T13:00:00Z"),
    entry("u1", "Errands", [], "2026-11-10T14:00:00Z", "2026-11-10T14:30:00Z"),
  ]
  const { text, html } = buildReport({ ...base, entries: mixed })
  expect(text).toContain("Work: 1h 00m")
  expect(text).toContain("No label: 30m")
  expect(html).toContain("No label")
  expect(html).toContain("height:8px")
})

test("the report compares the period with the one before, as the page does", () => {
  const { text, html } = buildReport({ ...base, previous: { total: 3_600_000, name: "the 2 days before" } })
  expect(text).toContain("▲ 1h 35m more than the 2 days before")
  expect(html).toContain("▲ 1h 35m more than the 2 days before")
  expect(buildReport({ ...base, previous: { total: 0, name: "last week" } }).text).toContain("Nothing tracked last week")
  expect(buildReport(base).text).not.toContain("than")
})
