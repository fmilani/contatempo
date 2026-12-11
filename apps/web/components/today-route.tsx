"use client"

import { writesSettled } from "@/app/actions"
import type { TodayData } from "@/lib/history-query"
import { takeStartRequest } from "@/lib/start-intent"
import { useApi, useServerData } from "./api-context"
import { TimeZoneProvider } from "./time-zone"
import { TodayView } from "./tracker"
import { useSignedIn } from "./use-signed-in"

// `initial` is what the server read: the page starts with it, showing times in the zone it was
// read in, so the server's HTML matches the first render. Signed in, changes made here clear the
// cached pages once they reach the server; signed out, they stay in this browser.
function TodayRoute({ initial: fromServer }: { initial?: TodayData }) {
  const signedIn = useSignedIn()
  const initial = useServerData() ? fromServer : undefined
  return (
    <TimeZoneProvider timeZone={initial?.timeZone}>
      <TodayView
        api={useApi()}
        initial={initial}
        onWritesSettled={signedIn ? () => void writesSettled() : undefined}
        takeStartRequest={takeStartRequest}
      />
    </TimeZoneProvider>
  )
}

export { TodayRoute }
