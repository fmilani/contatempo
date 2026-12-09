import "server-only"
import { cacheLife } from "next/cache"
import { cookies } from "next/headers"
import { createApi } from "@/lib/api"
import { TIME_ZONE_COOKIE } from "@/lib/history-query"
import { listRecentDays, type RecentData } from "@/lib/recent"
import { createReadClient } from "@/lib/supabase/server"
import { isSessionCookie } from "@/lib/session"
import { isTimeZone } from "@/lib/time"

// Recent's days are the user's local days, so they need the user's time zone. Before the browser
// has set the tz cookie, there's no data: the page reads in the browser, as it did before.
// Private and kept an hour, like History's; changes made in the app clear it at once. The running
// timer in it is a starting value only, which the page reads again whenever it opens.
export async function getRecentData(days: number): Promise<RecentData | null> {
  "use cache: private"
  cacheLife({ stale: 3600 })

  const jar = await cookies()
  const cookie = jar.get(TIME_ZONE_COOKIE)?.value
  if (!isTimeZone(cookie)) return null
  // Signed out, the records are in the browser, which reads them itself.
  if (!jar.getAll().some(isSessionCookie)) return null
  const api = createApi(await createReadClient())
  try {
    const [labels, running, entries] = await Promise.all([
      api.listLabels(),
      api.getRunning(),
      listRecentDays(api, days, cookie),
    ])
    return { timeZone: cookie, labels, running, entries }
  } catch {
    // The session ended or can't be read: the page reads in the browser instead of failing.
    return null
  }
}
