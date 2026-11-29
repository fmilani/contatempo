"use client"

import { writesSettled } from "@/app/actions"
import { useApi } from "./api-context"
import { TimerView } from "./tracker"

// Changes made here clear the History tab's cached data once they reach the server.
function TimerRoute() {
  return <TimerView api={useApi()} onWritesSettled={() => void writesSettled()} />
}

export { TimerRoute }
