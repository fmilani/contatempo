import type { Api, Entry, Label } from "./api"
import { keepRecentDays, startOfDay } from "./time"

// How many of the newest entries Recent asks for first: enough to hold two days almost always.
export const RECENT_PAGE = 50

// The finished entries of the `days` most recent local days that have any. One request for the
// newest entries usually covers them: when an older entry comes after the kept days, or there are
// no more entries, those days are whole. Only when the page ends inside them (a very busy day)
// does it look for where the days start, one small request per day, then lists them.
export async function listRecentDays(api: Api, days: number, timeZone?: string) {
  const newest = await api.listEntries({ labelIds: [], limit: RECENT_PAGE })
  const kept = keepRecentDays(newest, days, timeZone)
  if (newest.length < RECENT_PAGE || kept.length < newest.length) return kept

  let from: string | undefined
  for (let day = 0; day < days; day++) {
    const [latest] = await api.listEntries({ to: from, labelIds: [], limit: 1 })
    if (!latest) break
    from = startOfDay(latest.startedAt, timeZone)
  }
  return from ? api.listEntries({ from, labelIds: [] }) : []
}

// What the server gives the Timer page to start with: the labels, the running timer and Recent's
// days, read in `timeZone`, the user's, from the tz cookie. The running timer is a starting value
// only: the page always reads it again in the browser, since it may have changed elsewhere.
export type RecentData = { timeZone: string; labels: Label[]; running: Entry | null; entries: Entry[] }
