const pad = (value: number) => String(value).padStart(2, "0")

export function formatClock(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(seconds / 3600)}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`
}

export function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (hours > 0) return `${hours}h ${pad(minutes)}m`
  if (minutes > 0) return `${minutes}m`
  return `${seconds}s`
}

// A date's day as YYYY-MM-DD. In the machine's own time zone, or in `timeZone` when given: the
// server runs in UTC, so it passes the user's zone to group entries into the same days.
export function dateKey(date: Date, timeZone?: string) {
  if (!timeZone) return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  const { year, month, day } = zoneParts(timeZone, date.getTime())
  return `${year}-${pad(month)}-${pad(day)}`
}

// The start of the local day an instant falls on, as an instant, in `timeZone` when given.
export function startOfDay(iso: string, timeZone?: string) {
  if (timeZone) return startOfDayIn(dateKey(new Date(iso), timeZone), timeZone)
  const date = new Date(iso)
  date.setHours(0, 0, 0, 0)
  return date.toISOString()
}

// The entries of the first `days` local days in a list ordered newest first.
export function keepRecentDays<T extends { startedAt: string }>(
  entries: T[],
  days: number,
  timeZone?: string
) {
  const kept = new Set<string>()
  return entries.filter((entry) => {
    const key = dateKey(new Date(entry.startedAt), timeZone)
    if (kept.size < days) kept.add(key)
    return kept.has(key)
  })
}

function parseDateKey(key: string) {
  const [year, month, day] = key.split("-").map(Number)
  return new Date(year, month - 1, day)
}

function addDays(key: string, days: number) {
  const date = parseDateKey(key)
  date.setDate(date.getDate() + days)
  return dateKey(date)
}

export type DayRange = [from: string, to: string]

// Both days are inclusive and local; the instants are what the database compares.
export function rangeToInstants([from, to]: DayRange) {
  return {
    from: parseDateKey(from).toISOString(),
    to: parseDateKey(addDays(to, 1)).toISOString(),
  }
}

export function rangePresets(now: Date): { label: string; value: DayRange }[] {
  const today = dateKey(now)
  const weekStart = addDays(today, -((now.getDay() + 6) % 7))
  const monthStart = dateKey(new Date(now.getFullYear(), now.getMonth(), 1))
  const presets: { label: string; value: DayRange }[] = [
    { label: "Today", value: [today, today] },
    { label: "This week", value: [weekStart, today] },
    { label: "Last 7 days", value: [addDays(today, -6), today] },
    { label: "This month", value: [monthStart, today] },
  ]
  // Two presets can cover the same days, like "This week" and "Last 7 days" on a Sunday.
  return presets.filter(
    (preset, index) =>
      presets.findIndex((other) => other.value.join() === preset.value.join()) === index
  )
}

export function toLocalInput(iso: string) {
  const date = new Date(iso)
  return `${dateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function fromLocalInput(local: string) {
  return new Date(local).toISOString()
}

export function durationOf(entry: { startedAt: string; endedAt: string | null }, now = Date.now()) {
  const end = entry.endedAt ? Date.parse(entry.endedAt) : now
  return Math.max(0, end - Date.parse(entry.startedAt))
}

// The wall clock in `timeZone` at `instant`: its year, month, day, hour, minute and second.
function zoneParts(timeZone: string, instant: number) {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(instant)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)])
  ) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>
}

// How far `timeZone` is ahead of UTC at `instant`, in ms, from the wall time Intl gives there.
function zoneOffset(timeZone: string, instant: number) {
  const parts = zoneParts(timeZone, instant)
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  return wall - Math.floor(instant / 1000) * 1000
}

// The instant a local day starts in `timeZone`. The server runs in UTC, so it can't use local
// time the way the browser does; checking the offset twice handles a day that starts across a
// daylight saving change.
function startOfDayIn(key: string, timeZone: string) {
  const [year, month, day] = key.split("-").map(Number)
  const guess = Date.UTC(year, month - 1, day)
  const first = guess - zoneOffset(timeZone, guess)
  return new Date(guess - zoneOffset(timeZone, first)).toISOString()
}

// rangeToInstants for a given time zone, for the server: the same days, as instants there.
export function rangeToInstantsIn([from, to]: DayRange, timeZone: string) {
  return { from: startOfDayIn(from, timeZone), to: startOfDayIn(addDays(to, 1), timeZone) }
}

// Whether a name is a time zone this runtime knows, like "America/Sao_Paulo".
export function isTimeZone(name: string | undefined): name is string {
  if (!name) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name })
    return true
  } catch {
    return false
  }
}
