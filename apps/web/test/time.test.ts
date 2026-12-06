import { expect, test } from "bun:test"
import {
  dateKey,
  durationOf,
  formatClock,
  formatDuration,
  fromLocalInput,
  keepRecentDays,
  rangePresets,
  rangeToInstants,
  startOfDay,
  toLocalInput,
} from "@/lib/time"

test("formats durations", () => {
  expect(formatClock(3_723_000)).toBe("1:02:03")
  expect(formatClock(-5)).toBe("0:00:00")
  expect(formatDuration(45_000)).toBe("45s")
  expect(formatDuration(5 * 60_000)).toBe("5m")
  expect(formatDuration(3_723_000)).toBe("1h 02m")
})

test("a day range covers both local days in full", () => {
  const { from, to } = rangeToInstants(["2026-11-10", "2026-11-12"])
  expect(new Date(from)).toEqual(new Date(2026, 10, 10))
  expect(new Date(to)).toEqual(new Date(2026, 10, 13))
})

test("presets end today and start the week on Monday", () => {
  const presets = Object.fromEntries(
    rangePresets(new Date(2026, 10, 18, 9)).map((preset) => [preset.label, preset.value])
  )
  expect(presets).toEqual({
    Today: ["2026-11-18", "2026-11-18"],
    "This week": ["2026-11-16", "2026-11-18"],
    "Last 7 days": ["2026-11-12", "2026-11-18"],
    "This month": ["2026-11-01", "2026-11-18"],
  })
})

test("presets that cover the same days are offered once", () => {
  const sunday = rangePresets(new Date(2026, 10, 15, 9)).map((preset) => preset.label)
  expect(sunday).toEqual(["Today", "This week", "This month"])
  const firstOfMonth = rangePresets(new Date(2026, 11, 1, 9)).map((preset) => preset.label)
  expect(firstOfMonth).toEqual(["Today", "This week", "Last 7 days"])
})

test("local input values round-trip through UTC instants", () => {
  const iso = new Date(2026, 10, 15, 14, 30).toISOString()
  expect(toLocalInput(iso)).toBe("2026-11-15T14:30")
  expect(fromLocalInput("2026-11-15T14:30")).toBe(iso)
})

test("a running entry lasts until now", () => {
  const startedAt = "2026-11-15T10:00:00.000Z"
  expect(durationOf({ startedAt, endedAt: null }, Date.parse(startedAt) + 90_000)).toBe(90_000)
  expect(durationOf({ startedAt, endedAt: "2026-11-15T11:00:00.000Z" })).toBe(3_600_000)
})

test("finds the start of an instant's local day", () => {
  expect(startOfDay(new Date(2026, 10, 5, 23, 59).toISOString())).toBe(new Date(2026, 10, 5).toISOString())
  expect(startOfDay(new Date(2026, 10, 5).toISOString())).toBe(new Date(2026, 10, 5).toISOString())
})

test("keeps the entries of the first days in a newest-first list, whatever the gaps", () => {
  const on = (day: number, hour: number) => ({ startedAt: new Date(2026, 10, day, hour).toISOString(), id: `${day}-${hour}` })
  const list = [on(20, 9), on(20, 8), on(12, 23), on(12, 0), on(1, 10)]
  expect(keepRecentDays(list, 2).map((entry) => entry.id)).toEqual(["20-9", "20-8", "12-23", "12-0"])
  expect(keepRecentDays(list, 1).map((entry) => entry.id)).toEqual(["20-9", "20-8"])
  expect(keepRecentDays([], 2)).toEqual([])
})

test("a day range in a time zone becomes the instants that zone's days start", async () => {
  const { rangeToInstantsIn, isTimeZone } = await import("@/lib/time")
  expect(rangeToInstantsIn(["2026-11-10", "2026-11-12"], "America/Sao_Paulo")).toEqual({
    from: "2026-11-10T03:00:00.000Z",
    to: "2026-11-13T03:00:00.000Z",
  })
  expect(rangeToInstantsIn(["2026-11-10", "2026-11-10"], "UTC")).toEqual({
    from: "2026-11-10T00:00:00.000Z",
    to: "2026-11-11T00:00:00.000Z",
  })
  expect(rangeToInstantsIn(["2026-06-01", "2026-06-01"], "Asia/Kolkata").from).toBe("2026-05-31T18:30:00.000Z")
  // New York's day of the March change starts at 05:00Z (EST); the next at 04:00Z (EDT).
  expect(rangeToInstantsIn(["2026-03-08", "2026-03-08"], "America/New_York")).toEqual({
    from: "2026-03-08T05:00:00.000Z",
    to: "2026-03-09T04:00:00.000Z",
  })
  expect(isTimeZone("America/Sao_Paulo")).toBe(true)
  expect(isTimeZone("Not/AZone")).toBe(false)
  expect(isTimeZone(undefined)).toBe(false)
})

test("days and their starts can be read in a given time zone", () => {
  // 2026-11-27 23:30 UTC is still the 27th in São Paulo, already the 28th in Tokyo.
  const late = new Date("2026-11-27T23:30:00Z")
  expect(dateKey(late, "UTC")).toBe("2026-11-27")
  expect(dateKey(late, "America/Sao_Paulo")).toBe("2026-11-27")
  expect(dateKey(late, "Asia/Tokyo")).toBe("2026-11-28")
  expect(startOfDay(late.toISOString(), "Asia/Tokyo")).toBe("2026-11-27T15:00:00.000Z")
  expect(startOfDay(late.toISOString(), "America/Sao_Paulo")).toBe("2026-11-27T03:00:00.000Z")

  // The same entries fall into different days, so a zone keeps different ones.
  const entries = ["2026-11-27T23:30:00Z", "2026-11-27T10:00:00Z", "2026-11-26T10:00:00Z"].map((startedAt) => ({ startedAt }))
  expect(keepRecentDays(entries, 2, "UTC")).toHaveLength(3)
  expect(keepRecentDays(entries, 2, "Asia/Tokyo")).toHaveLength(2)
})
