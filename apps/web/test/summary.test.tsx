import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, test } from "bun:test"
import { EntryList } from "@/components/entry-list"
import { HistorySummary } from "@/components/history-summary"
import type { Entry, Label } from "@/lib/api"

// The totals end a running entry's time at the `now` they're given, not at the real clock, so they
// stay in step with the row and the timer, which tick from the same clock.
const work: Label = { id: "work", name: "Work", color: "#2563eb" }
const start = Date.parse("2026-11-22T09:00:00Z")
const running: Entry = { id: "r", description: "Live", labelIds: ["work"], startedAt: new Date(start).toISOString(), endedAt: null }

// The History summary for the week of `start`, with `entries` in it and nothing the week before.
function renderSummary(entries: Entry[], labels: Label[], now: number, labelIds: string[] = []) {
  return render(
    <HistorySummary
      entries={entries}
      previous={[]}
      labels={labels}
      range={["2026-11-16", "2026-11-22"]}
      from="2026-11-16T00:00:00.000Z"
      previousFrom="2026-11-09T00:00:00.000Z"
      today="2026-11-22"
      timeZone="UTC"
      now={now}
      labelIds={labelIds}
      onToggleLabel={() => {}}
      onClearLabels={() => {}}
      onPickDay={() => {}}
      onPickRange={() => {}}
    />
  )
}

test("the summary totals end a running entry at the given time", () => {
  renderSummary([running], [work], start + 25 * 60_000)
  const summary = within(screen.getByRole("region", { name: "Summary" }))
  // The total, the label's line, and the day's bar.
  expect(summary.getAllByText("25m").length).toBeGreaterThan(0)
  expect(summary.getByRole("button", { name: /^Only Work:/ }).textContent).toContain("25m")
  expect(summary.getByRole("button", { name: "Sunday, November 22: 25m" })).toBeTruthy()
})

test("the list row and its day subtotal end a running entry at the given time", () => {
  render(<EntryList entries={[running]} labels={[work]} now={start + 40 * 60_000} />)
  expect(screen.getAllByText("40m")).toHaveLength(2)
})

test("a day's name is its full date, read once, whatever form is shown", async () => {
  render(<EntryList entries={[running]} labels={[work]} now={start + 60_000} />)

  const full = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(start))
  // The day is named by its full date, and described by its total.
  const day = await screen.findByRole("listitem", { name: full })
  // What aria-describedby points to: the day's hidden description.
  const description = (day.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ")
  expect(description).toBe("1m tracked")
  // The collapse button reads the same full date, without the short form or total.
  expect(screen.getByRole("button", { name: full })).toBeTruthy()
})

test("a day's header shows its labels as dots only while collapsed, most time first, and no entry count", async () => {
  const user = userEvent.setup()
  const admin: Label = { id: "admin", name: "Admin", color: "#16a34a" }
  const at = (id: string, labelIds: string[], hour: number, minutes: number): Entry => ({
    id,
    description: id,
    labelIds,
    startedAt: `2026-11-22T${String(hour).padStart(2, "0")}:00:00Z`,
    endedAt: `2026-11-22T${String(hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00Z`,
  })
  // Admin has more time than Work on the day; "gone" is a label that no longer exists.
  render(
    <EntryList
      entries={[at("a", ["work"], 9, 20), at("b", ["admin", "gone"], 11, 45), at("c", [], 13, 10)]}
      labels={[work, admin]}
    />,
  )
  const toggle = screen.getByRole("button", { expanded: true })
  const day = toggle.closest("[data-day]") as HTMLElement
  // The label shown by name, then those shown as dots.
  const dots = () => [
    ...[...day.querySelectorAll(".day-label-name")].map((name) => name.textContent),
    ...[...day.querySelectorAll<HTMLElement>(".day-label-dot")].map((dot) => dot.title),
  ]

  expect(day.querySelector(".day-count")).toBeNull()
  expect(day.textContent).not.toMatch(/entr(y|ies)/)
  // Open, the entries show their own labels: no dots.
  expect(dots()).toEqual([])

  await user.click(toggle)
  expect(dots()).toEqual(["Admin", "Work"])
  expect(day.querySelector(".day-labels")?.getAttribute("aria-hidden")).toBe("true")
  const description = (day.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ")
  expect(description).toBe("1h 15m tracked, entries hidden, labelled Admin and Work")

  await user.click(toggle)
  expect(dots()).toEqual([])
})

// Nothing is split: an entry with several labels counts in full toward each, in the list and in the
// small charts, so a label on every entry looks just like the day's whole bar.
const admin: Label = { id: "admin", name: "Admin", color: "#16a34a" }
const sundayEntry = (id: string, labelIds: string[], minutes: number): Entry => ({
  id,
  description: id,
  labelIds,
  startedAt: new Date(start).toISOString(),
  endedAt: new Date(start + minutes * 60_000).toISOString(),
})
const sunday = [sundayEntry("a", ["work"], 90), sundayEntry("b", ["work", "admin"], 60), sundayEntry("c", [], 15)]
// A label's small chart: each day's bar height, and its colour where it has time.
const spark = (name: RegExp) =>
  [...screen.getByRole("button", { name }).querySelectorAll<HTMLElement>(".history-label-spark > span")].map(
    (day) => `${day.style.height || "-"} ${day.style.backgroundColor}`.trim()
  )

test("each day's bar is its whole time, and each label's small chart its full time on the same scale", () => {
  renderSummary(sunday, [work, admin], start + 3 * 3_600_000)
  const summary = within(screen.getByRole("region", { name: "Summary" }))

  const bar = summary.getByRole("button", { name: "Sunday, November 22: 2h 45m" })
  // In one grey, with no label picked: nothing filled in.
  expect(bar.querySelector(".history-bar")?.getAttribute("style")).toContain("height: 100%")
  expect(bar.querySelectorAll(".history-bar-part")).toHaveLength(0)
  // The list counts the shared hour toward each, and says so.
  expect(summary.getByRole("button", { name: /^Only Work:/ }).textContent).toContain("2h 30m")
  expect(summary.getByRole("button", { name: /^Only Admin:/ }).textContent).toContain("1h 00m")
  expect(summary.getByText(/counts toward each of them/)).toBeTruthy()
  // Each label's week: empty days, then Sunday at its full time against the day's 2h 45m.
  const empty = Array(6).fill("-")
  expect(spark(/^Only Work:/)).toEqual([...empty, "90.9091% rgb(37, 99, 235)"])
  expect(spark(/^Only Admin:/)).toEqual([...empty, "36.3636% rgb(22, 163, 74)"])
})

test("with a label picked, each bar fills in its full time, in its colour, over the day's whole", () => {
  renderSummary(sunday, [work, admin], start + 3 * 3_600_000, ["work"])
  const summary = within(screen.getByRole("region", { name: "Summary" }))

  const bar = summary.getByRole("button", { name: "Sunday, November 22: 2h 45m, Work 2h 30m" })
  const filled = bar.querySelector<HTMLElement>(".history-bar-part[data-picked]")!
  expect(filled.style.height).toBe("90.9091%")
  expect(filled.style.backgroundColor).toBe("rgb(37, 99, 235)")
})

test("without any time, the summary has no chart and no labels", () => {
  renderSummary([], [work], start)
  const summary = within(screen.getByRole("region", { name: "Summary" }))
  expect(summary.getByText("0s")).toBeTruthy()
  expect(summary.queryByRole("list")).toBeNull()
})

test("with no labelled time, there's no time by label, only the total and the chart", () => {
  const unlabeled: Entry = { ...running, id: "u", labelIds: [], endedAt: new Date(start + 30 * 60_000).toISOString() }
  renderSummary([unlabeled], [work], start + 60 * 60_000)
  const summary = within(screen.getByRole("region", { name: "Summary" }))
  expect(summary.getAllByText("30m").length).toBeGreaterThan(0)
  expect(summary.queryByRole("list", { name: "Time by label" })).toBeNull()
  expect(summary.getByRole("list", { name: "Time by day" })).toBeTruthy()
})

test("a collapsed day names its top label, shows a few more as dots, and counts the rest", async () => {
  const user = userEvent.setup()
  const labels: Label[] = Array.from({ length: 7 }, (_, index) => ({
    id: `l${index}`,
    name: `Label ${index}`,
    color: "#2563eb",
  }))
  // One entry per label, each longer than the next, so they rank in order.
  const entries: Entry[] = labels.map((label, index) => ({
    id: `e${index}`,
    description: "",
    labelIds: [label.id],
    startedAt: `2026-11-22T${String(8 + index).padStart(2, "0")}:00:00Z`,
    endedAt: `2026-11-22T${String(8 + index).padStart(2, "0")}:${String(50 - index * 5).padStart(2, "0")}:00Z`,
  }))
  render(<EntryList entries={entries} labels={labels} />)
  await user.click(screen.getByRole("button", { expanded: true }))

  const header = screen.getByRole("button", { expanded: false })
  // The top label by name, so the day reads without telling colors apart.
  expect(header.querySelector(".day-label-name")?.textContent).toBe("Label 0")
  // Then three more as dots, and +3 for the rest: no dot is ever cut off.
  expect([...header.querySelectorAll<HTMLElement>(".day-label-dot")].map((dot) => dot.title)).toEqual([
    "Label 1",
    "Label 2",
    "Label 3",
  ])
  expect(header.querySelector(".day-label-more")?.textContent).toBe("+3")
})

test("the list shows times and days in the page's time zone, not the machine's", async () => {
  const { TimeZoneProvider } = await import("@/components/time-zone")
  // 14:00 UTC on the 27th: 23:00 that day in Tokyo, 11:00 in São Paulo.
  const entry: Entry = { id: "z", description: "Zoned", labelIds: [], startedAt: "2026-11-27T14:00:00Z", endedAt: "2026-11-27T14:40:00Z" }
  const { unmount } = render(
    <TimeZoneProvider timeZone="Asia/Tokyo">
      <EntryList entries={[entry]} labels={[]} />
    </TimeZoneProvider>
  )
  expect(document.querySelector(".entry-times")?.textContent).toMatch(/^11:00 PM\s*–\s*11:40 PM$/)
  expect(document.querySelector("time")?.getAttribute("dateTime")).toBe("2026-11-27")
  unmount()

  // An entry at 23:30 UTC is on the 28th in Tokyo.
  render(
    <TimeZoneProvider timeZone="Asia/Tokyo">
      <EntryList entries={[{ ...entry, startedAt: "2026-11-27T23:30:00Z", endedAt: "2026-11-28T00:10:00Z" }]} labels={[]} />
    </TimeZoneProvider>
  )
  expect(document.querySelector("time")?.getAttribute("dateTime")).toBe("2026-11-28")
})

test("editing a time in the list keeps it in the page's time zone", async () => {
  const { TimeZoneProvider } = await import("@/components/time-zone")
  const user = userEvent.setup()
  const saved: Entry[] = []
  const entry: Entry = { id: "z", description: "Zoned", labelIds: [], startedAt: "2026-11-27T14:00:00Z", endedAt: "2026-11-27T14:40:00Z" }
  render(
    <TimeZoneProvider timeZone="Asia/Tokyo">
      <EntryList entries={[entry]} labels={[]} onSave={(next) => saved.push(next)} onCreateLabel={() => ({ id: "x", name: "x", color: "#000000" })} />
    </TimeZoneProvider>
  )
  // The start is 11:00 PM in Tokyo; 10:15 PM there is 13:15 UTC, on the same day.
  await user.click(screen.getByRole("button", { name: /^Change start time of Zoned/ }))
  await user.keyboard("1015p{Enter}")
  expect(saved.at(-1)?.startedAt).toBe("2026-11-27T13:15:00.000Z")
})
