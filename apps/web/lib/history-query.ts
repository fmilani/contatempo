import type { DayRange } from "./time"

// The history filters as they appear in the URL: ?from=2026-11-01&to=2026-11-21&label=<id>&label=<id>
export type HistoryQuery = { range: DayRange | null; labelIds: string[] }

export const emptyHistoryQuery: HistoryQuery = { range: null, labelIds: [] }

// Date.parse accepts 2026-02-30 and rolls it into March, so the day must read back unchanged.
const isDay = (value: string | null): value is string =>
  value !== null &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)

export function parseHistoryQuery(params: URLSearchParams): HistoryQuery {
  const from = params.get("from")
  const to = params.get("to")
  return {
    range: isDay(from) && isDay(to) && from <= to ? [from, to] : null,
    labelIds: [...new Set(params.getAll("label").filter(Boolean))],
  }
}

export function serializeHistoryQuery({ range, labelIds }: HistoryQuery) {
  const params = new URLSearchParams()
  if (range) {
    params.set("from", range[0])
    params.set("to", range[1])
  }
  for (const id of labelIds) params.append("label", id)
  return params.toString()
}

// What the server gives the History page to start with: its labels, the finished entries of its
// period, whatever the label filter, and the previous period's, for the comparison. `filterKey` names the filters as the instants they mean, so the browser can tell
// whether the data fits its own reading of them; a time zone the server didn't know yet makes them
// differ. The running timer isn't included: it changes by the second, so it's always read fresh.
export type HistoryData = {
  filterKey: string
  // The user's time zone, from the tz cookie, which the server read the days in. Undefined before
  // the browser has set it: then nothing time-based is rendered on the server.
  timeZone?: string
  // Today in that zone, which the page's default period, this week, is worked out from.
  today?: string
  labels: import("./api").Label[]
  entries: import("./api").Entry[]
  previous?: import("./api").Entry[]
}

// What the server gives the Today page to start with: History's data for today, plus the running
// timer, read fresh again by the page, since it may have changed elsewhere.
export type TodayData = HistoryData & { timeZone: string; today: string; running: import("./api").Entry | null }

export function filterKey(from: string | undefined, to: string | undefined, labelIds: string[]) {
  return JSON.stringify([from ?? null, to ?? null, labelIds])
}

// The browser writes its time zone here, so the server can tell where the user's days start.
export const TIME_ZONE_COOKIE = "tz"
