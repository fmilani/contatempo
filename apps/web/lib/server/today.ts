import "server-only"
import { cacheLife } from "next/cache"
import { cookies } from "next/headers"
import { createApi } from "@/lib/api"
import { filterKey, TIME_ZONE_COOKIE, type TodayData } from "@/lib/history-query"
import { createReadClient } from "@/lib/supabase/server"
import { isSessionCookie } from "@/lib/session"
import { dateKey, isTimeZone, rangeToInstantsIn } from "@/lib/time"

// Today is the user's local day, so it needs the user's time zone. Before the browser has set the
// tz cookie, there's no data: the page reads in the browser. Private and kept an hour, like
// History's; changes made in the app clear it at once, and a page from yesterday's cache reads
// for itself, since its day is no longer today. The running timer in it is a starting value only,
// which the page reads again whenever it opens.
export async function getTodayData(): Promise<TodayData | null> {
  "use cache: private"
  cacheLife({ stale: 3600 })

  const jar = await cookies()
  const zone = jar.get(TIME_ZONE_COOKIE)?.value
  if (!isTimeZone(zone)) return null
  // Signed out, the records are in the browser, which reads them itself.
  if (!jar.getAll().some(isSessionCookie)) return null
  const today = dateKey(new Date(), zone)
  const { from, to } = rangeToInstantsIn([today, today], zone)
  const api = createApi(await createReadClient())
  try {
    const [labels, running, entries] = await Promise.all([
      api.listLabels(),
      api.getRunning(),
      api.listEntries({ from, to, labelIds: [] }),
    ])
    return { filterKey: filterKey(from, to, []), timeZone: zone, today, labels, running, entries }
  } catch {
    // The session ended or can't be read: the page reads in the browser instead of failing.
    return null
  }
}
