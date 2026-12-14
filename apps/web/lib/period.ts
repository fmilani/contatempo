import type { DayRange } from "./time"

// The History page shows one period at a time: a week from Monday, a calendar month or a year, or
// any span of days picked on the calendar. Periods are days, as YYYY-MM-DD, both ends included;
// the math is done in UTC so a daylight saving change can't shift a day.
export type Period = "week" | "month" | "year"

const DAY = 86_400_000

const toUtc = (key: string) => Date.parse(`${key}T00:00:00Z`)
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function addDays(key: string, days: number) {
  return fromUtc(toUtc(key) + days * DAY)
}

// How many days a range covers, both ends included.
export function rangeLength([from, to]: DayRange) {
  return Math.round((toUtc(to) - toUtc(from)) / DAY) + 1
}

function monthStart(key: string, months = 0) {
  const date = new Date(toUtc(key))
  return fromUtc(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1))
}

// The week, month or year a day falls in.
export function periodRange(period: Period, day: string): DayRange {
  if (period === "week") {
    const monday = addDays(day, -((new Date(toUtc(day)).getUTCDay() + 6) % 7))
    return [monday, addDays(monday, 6)]
  }
  if (period === "month") {
    const first = monthStart(day)
    return [first, addDays(monthStart(day, 1), -1)]
  }
  const year = day.slice(0, 4)
  return [`${year}-01-01`, `${year}-12-31`]
}

// Which period a range is exactly, or null for any other span of days.
export function periodOf(range: DayRange): Period | null {
  for (const period of ["week", "month", "year"] as const) {
    const exact = periodRange(period, range[0])
    if (exact[0] === range[0] && exact[1] === range[1]) return period
  }
  return null
}

// The range `steps` periods later, or earlier when negative. Any other span moves by its length.
export function shiftRange(range: DayRange, steps: number): DayRange {
  const period = periodOf(range)
  if (period === "week") return [addDays(range[0], 7 * steps), addDays(range[1], 7 * steps)]
  if (period === "month") return periodRange("month", monthStart(range[0], steps))
  if (period === "year") return periodRange("year", monthStart(range[0], 12 * steps))
  const length = rangeLength(range)
  return [addDays(range[0], length * steps), addDays(range[1], length * steps)]
}

export const previousRange = (range: DayRange) => shiftRange(range, -1)

export const inRange = (day: string, [from, to]: DayRange) => from <= day && day <= to

// The range the page opens on, without dates in its URL: this week.
export const defaultRange = (today: string) => periodRange("week", today)

// What the previous period is called in "3h more than last week".
export function previousName(range: DayRange) {
  const period = periodOf(range)
  if (period) return `last ${period}`
  return `the ${rangeLength(range)} days before`
}

// A day key as a date at noon UTC, so formatting it in UTC gives that day in any locale.
export const dayDate = (key: string) => new Date(`${key}T12:00:00Z`)

// The period as the page titles it: "Dec 7 – 13", "December 2026", "2026", or the span's dates.
// The year is left off a week or span in the current year.
export function periodTitle(range: DayRange, today: string, locale?: string) {
  const period = periodOf(range)
  if (period === "year") return range[0].slice(0, 4)
  if (period === "month") {
    return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
      dayDate(range[0])
    )
  }
  const sameYear = range[0].slice(0, 4) === today.slice(0, 4) && range[1].slice(0, 4) === today.slice(0, 4)
  const format = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  })
  return range[0] === range[1]
    ? format.format(dayDate(range[0]))
    : format.formatRange(dayDate(range[0]), dayDate(range[1]))
}

// The chart's bars: a day each for up to two weeks of days, a week each, from Monday, for up to
// thirteen weeks, like a month, and otherwise a month each. Weeks and months are cut to the range.
export type Bucket = { key: string; from: string; to: string; kind: "day" | "week" | "month" }

export function buckets(range: DayRange): Bucket[] {
  const result: Bucket[] = []
  const length = rangeLength(range)
  if (length <= 14) {
    for (let day = range[0]; day <= range[1]; day = addDays(day, 1)) {
      result.push({ key: day, from: day, to: day, kind: "day" })
    }
    return result
  }
  if (length <= 13 * 7) {
    for (let monday = periodRange("week", range[0])[0]; monday <= range[1]; monday = addDays(monday, 7)) {
      const sunday = addDays(monday, 6)
      result.push({
        key: monday,
        from: monday < range[0] ? range[0] : monday,
        to: sunday > range[1] ? range[1] : sunday,
        kind: "week",
      })
    }
    return result
  }
  for (let first = monthStart(range[0]); first <= range[1]; first = monthStart(first, 1)) {
    const last = addDays(monthStart(first, 1), -1)
    result.push({
      key: first.slice(0, 7),
      from: first < range[0] ? range[0] : first,
      to: last > range[1] ? range[1] : last,
      kind: "month",
    })
  }
  return result
}
