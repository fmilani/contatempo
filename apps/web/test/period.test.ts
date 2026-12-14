import { expect, test } from "bun:test"
import {
  buckets,
  defaultRange,
  periodOf,
  periodRange,
  periodTitle,
  previousName,
  previousRange,
  shiftRange,
} from "@/lib/period"

test("a week runs Monday to Sunday, a month and a year in full", () => {
  // Thursday, December 10, 2026.
  expect(periodRange("week", "2026-12-10")).toEqual(["2026-12-07", "2026-12-13"])
  expect(periodRange("week", "2026-12-13")).toEqual(["2026-12-07", "2026-12-13"])
  expect(periodRange("month", "2026-02-14")).toEqual(["2026-02-01", "2026-02-28"])
  expect(periodRange("month", "2028-02-14")).toEqual(["2028-02-01", "2028-02-29"])
  expect(periodRange("year", "2026-12-10")).toEqual(["2026-01-01", "2026-12-31"])
  expect(defaultRange("2026-12-10")).toEqual(["2026-12-07", "2026-12-13"])
})

test("a range is a week, a month, a year, or another span", () => {
  expect(periodOf(["2026-12-07", "2026-12-13"])).toBe("week")
  expect(periodOf(["2026-11-01", "2026-11-30"])).toBe("month")
  expect(periodOf(["2026-01-01", "2026-12-31"])).toBe("year")
  expect(periodOf(["2026-12-08", "2026-12-14"])).toBeNull()
})

test("stepping moves by the period, across months and years", () => {
  expect(shiftRange(["2026-12-28", "2027-01-03"], 1)).toEqual(["2027-01-04", "2027-01-10"])
  expect(shiftRange(["2026-03-01", "2026-03-31"], -1)).toEqual(["2026-02-01", "2026-02-28"])
  expect(shiftRange(["2026-12-01", "2026-12-31"], 1)).toEqual(["2027-01-01", "2027-01-31"])
  expect(previousRange(["2026-01-01", "2026-12-31"])).toEqual(["2025-01-01", "2025-12-31"])
  // Any other span moves by its own length.
  expect(previousRange(["2026-12-08", "2026-12-10"])).toEqual(["2026-12-05", "2026-12-07"])
  expect(previousName(["2026-12-08", "2026-12-10"])).toBe("the 3 days before")
  expect(previousName(["2026-12-07", "2026-12-13"])).toBe("last week")
})

test("the title says the period plainly, with the year only when it isn't this one", () => {
  const today = "2026-12-10"
  expect(periodTitle(["2026-12-07", "2026-12-13"], today, "en-US")).toBe("Dec 7 – 13")
  expect(periodTitle(["2026-11-30", "2026-12-06"], today, "en-US")).toBe("Nov 30 – Dec 6")
  expect(periodTitle(["2025-12-29", "2026-01-04"], today, "en-US")).toBe("Dec 29, 2025 – Jan 4, 2026")
  expect(periodTitle(["2026-12-01", "2026-12-31"], today, "en-US")).toBe("December 2026")
  expect(periodTitle(["2026-01-01", "2026-12-31"], today, "en-US")).toBe("2026")
  expect(periodTitle(["2026-12-10", "2026-12-10"], today, "en-US")).toBe("Dec 10")
})

test("the chart has a bar a day up to two weeks, a bar a week up to thirteen, then a bar a month", () => {
  expect(buckets(["2026-12-07", "2026-12-13"]).map((bucket) => bucket.key)).toEqual([
    "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13",
  ])
  expect(buckets(["2026-12-01", "2026-12-14"])).toHaveLength(14)
  // A month: its weeks from Monday, the first and last cut to the month.
  expect(buckets(["2026-12-01", "2026-12-31"]).map((bucket) => [bucket.from, bucket.to, bucket.kind])).toEqual([
    ["2026-12-01", "2026-12-06", "week"],
    ["2026-12-07", "2026-12-13", "week"],
    ["2026-12-14", "2026-12-20", "week"],
    ["2026-12-21", "2026-12-27", "week"],
    ["2026-12-28", "2026-12-31", "week"],
  ])
  expect(buckets(["2026-10-01", "2026-12-30"])).toHaveLength(14)
  expect(buckets(["2026-10-01", "2026-12-31"])[0].kind).toBe("month")
  const year = buckets(["2026-01-01", "2026-12-31"])
  expect(year).toHaveLength(12)
  expect(year[1]).toEqual({ key: "2026-02", from: "2026-02-01", to: "2026-02-28", kind: "month" })
  // A span of weeks that starts midweek cuts its first and last weeks to the span.
  const weeks = buckets(["2026-10-15", "2026-12-05"])
  expect(weeks).toHaveLength(8)
  expect([weeks[0].from, weeks[0].to, weeks[7].from, weeks[7].to]).toEqual(["2026-10-15", "2026-10-18", "2026-11-30", "2026-12-05"])
  // A span of months that starts mid-month cuts its first and last months to the span.
  const span = buckets(["2026-08-15", "2026-12-05"])
  expect(span.map((bucket) => [bucket.from, bucket.to])).toEqual([
    ["2026-08-15", "2026-08-31"],
    ["2026-09-01", "2026-09-30"],
    ["2026-10-01", "2026-10-31"],
    ["2026-11-01", "2026-11-30"],
    ["2026-12-01", "2026-12-05"],
  ])
})
