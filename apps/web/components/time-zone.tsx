"use client"

import { createContext, use, useMemo, type ReactNode } from "react"

// The time zone every time and day on the page is shown in. The server renders in UTC, so the
// page passes it the user's zone from the tz cookie; the browser then shows the same times, and
// the HTML the server sent matches the first render. Without one, the browser's own zone is used,
// as before: then nothing time-based is rendered on the server.
const TimeZoneContext = createContext<string | undefined>(undefined)

function TimeZoneProvider({ timeZone, children }: { timeZone?: string; children: ReactNode }) {
  return <TimeZoneContext value={timeZone}>{children}</TimeZoneContext>
}

function useTimeZone() {
  return use(TimeZoneContext)
}

// The list's formatters, in the page's time zone.
function useTimeFormats() {
  const timeZone = useTimeZone()
  return useMemo(() => timeFormats(timeZone), [timeZone])
}

function timeFormats(timeZone: string | undefined) {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(undefined, { ...options, timeZone })
  // Two-digit hours in the list, so the times line up row under row: 09:05, not 9:05.
  const row = format({ hour: "2-digit", minute: "2-digit" })
  const rowOptions = row.resolvedOptions()
  return {
    timeZone,
    day: format({ weekday: "long", month: "long", day: "numeric", year: "numeric" }),
    // Shorter day names on narrow screens, so a day's name fits on one line with its labels and
    // total. The year is left out there; screen readers still get the full date.
    shortDay: format({ weekday: "short", month: "short", day: "numeric" }),
    time: format({ hour: "numeric", minute: "2-digit" }),
    row,
    // The time editor shows the same clock as the list.
    rowLocale: rowOptions.locale,
    rowHourCycle: (rowOptions.hourCycle === "h11" || rowOptions.hourCycle === "h12" ? 12 : 24) as
      | 12
      | 24,
  }
}

type TimeFormats = ReturnType<typeof timeFormats>

export { TimeZoneProvider, timeFormats, useTimeFormats, useTimeZone, type TimeFormats }
