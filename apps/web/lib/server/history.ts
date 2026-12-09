import "server-only"
import { cacheLife } from "next/cache"
import { cookies } from "next/headers"
import { createApi } from "@/lib/api"
import {
  filterKey,
  parseHistoryQuery,
  TIME_ZONE_COOKIE,
  type HistoryData,
} from "@/lib/history-query"
import { createReadClient } from "@/lib/supabase/server"
import { isSessionCookie } from "@/lib/session"
import { isTimeZone, rangeToInstantsIn } from "@/lib/time"

// Per user, so it's private: kept in the browser's router cache, never on the server, which lets
// the History tab be prefetched with the data in it. It stays fresh for an hour; a change made in
// the app clears it at once, and the page reads again when it comes back into view.
export async function getHistoryData(query: string): Promise<HistoryData | undefined> {
  "use cache: private"
  cacheLife({ stale: 3600 })

  const { range, labelIds } = parseHistoryQuery(new URLSearchParams(query))
  const jar = await cookies()
  // Signed out, the records are in the browser, which reads them itself.
  if (!jar.getAll().some(isSessionCookie)) return undefined
  const cookie = jar.get(TIME_ZONE_COOKIE)?.value
  const timeZone = isTimeZone(cookie) ? cookie : undefined
  const instants: { from?: string; to?: string } = range
    ? rangeToInstantsIn(range, timeZone ?? "UTC")
    : {}
  const api = createApi(await createReadClient())
  try {
    const [labels, entries] = await Promise.all([
      api.listLabels(),
      api.listEntries({ ...instants, labelIds }),
    ])
    return { filterKey: filterKey(instants.from, instants.to, labelIds), timeZone, labels, entries }
  } catch {
    // The session ended or can't be read: the page reads in the browser instead of failing.
    return undefined
  }
}
