import type { Metadata } from "next"
import { Suspense } from "react"
import { TodayRoute } from "@/components/today-route"
import { TodayLoading } from "@/components/tracker"
import { getTodayData } from "@/lib/server/today"

export const metadata: Metadata = { title: "Today" }

// Today's entries and the running timer are read on the server and cached per user in the browser,
// so the Today tab is prefetched with them. Only they wait behind the fallback.
export default function TodayPage() {
  return (
    // The page's top as it will be, so nothing moves when the entries come.
    <Suspense fallback={<TodayLoading />}>
      <Today />
    </Suspense>
  )
}

async function Today() {
  const data = await getTodayData()
  return <TodayRoute initial={data ?? undefined} />
}
