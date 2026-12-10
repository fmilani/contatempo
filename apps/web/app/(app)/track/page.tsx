import type { Metadata } from "next"
import { Suspense } from "react"
import { RECENT_DAYS } from "@/components/recent-days"
import { TimerRoute } from "@/components/timer-route"
import { getRecentData } from "@/lib/server/recent"

export const metadata: Metadata = { title: "Track" }

// The labels, Recent's days and the running timer are read on the server and cached per user in
// the browser, so the Track tab is prefetched with them. Only they wait behind the fallback.
export default function TimerPage() {
  return (
    <Suspense>
      <Timer />
    </Suspense>
  )
}

async function Timer() {
  const data = await getRecentData(RECENT_DAYS)
  return <TimerRoute initial={data ?? undefined} />
}
