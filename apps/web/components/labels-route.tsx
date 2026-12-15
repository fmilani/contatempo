"use client"

import { useSyncExternalStore } from "react"
import { writesSettled } from "@/app/actions"
import { useApi } from "./api-context"
import { useSignedIn } from "./use-signed-in"
import { LabelsHeading, LabelsView } from "./labels-view"

const none = () => () => {}

// The labels are read in the browser, and their times count with the running timer, from the
// clock: the server, which can't read the clock while prerendering, renders the heading and a
// loading line, and the browser the rest.
function LabelsRoute() {
  const api = useApi()
  const signedIn = useSignedIn()
  const browser = useSyncExternalStore(none, () => true, () => false)
  if (!browser) {
    return (
      <section aria-labelledby="labels-heading" className="flex flex-col gap-4">
        <LabelsHeading />
        <p role="status" className="text-(--ui-muted-foreground)">
          Loading labels…
        </p>
      </section>
    )
  }
  return <LabelsView api={api} onWritesSettled={signedIn ? () => void writesSettled() : undefined} />
}

export { LabelsRoute }
