"use client"

import { writesSettled } from "@/app/actions"
import { takeStartRequest } from "@/lib/start-intent"
import type { RecentData } from "@/lib/recent"
import { useApi, useServerData } from "./api-context"
import { TimeZoneProvider } from "./time-zone"
import { TimerView } from "./tracker"
import { useSignedIn } from "./use-signed-in"

// `initial` is what the server read: the page starts with it, showing times in the zone it was
// read in, so the server's HTML matches the first render. Signed in, changes made here clear the
// cached pages once they reach the server; signed out, they stay in this browser.
function TimerRoute({ initial: fromServer }: { initial?: RecentData }) {
  const signedIn = useSignedIn()
  const initial = useServerData() ? fromServer : undefined
  return (
    <TimeZoneProvider timeZone={initial?.timeZone}>
      <TimerView
        api={useApi()}
        initialRecent={initial}
        onWritesSettled={signedIn ? () => void writesSettled() : undefined}
        takeStartRequest={takeStartRequest}
      />
    </TimeZoneProvider>
  )
}

export { TimerRoute }
