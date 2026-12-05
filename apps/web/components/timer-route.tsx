"use client"

import { writesSettled } from "@/app/actions"
import { takeStartRequest } from "@/lib/start-intent"
import type { RecentData } from "@/lib/recent"
import { useApi } from "./api-context"
import { TimeZoneProvider } from "./time-zone"
import { TimerView } from "./tracker"

// `initial` is what the server read: the page starts with it, showing times in the zone it was
// read in, so the server's HTML matches the first render. Changes made here clear the cached
// pages once they reach the server.
function TimerRoute({ initial }: { initial?: RecentData }) {
  return (
    <TimeZoneProvider timeZone={initial?.timeZone}>
      <TimerView
        api={useApi()}
        initialRecent={initial}
        onWritesSettled={() => void writesSettled()}
        takeStartRequest={takeStartRequest}
      />
    </TimeZoneProvider>
  )
}

export { TimerRoute }
