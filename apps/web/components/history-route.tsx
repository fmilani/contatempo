"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { useState } from "react"
import { writesSettled } from "@/app/actions"
import { emailHistoryReport } from "@/app/report-action"
import {
  parseHistoryQuery,
  serializeHistoryQuery,
  type HistoryData,
  type HistoryQuery,
} from "@/lib/history-query"
import { useApi, useServerData } from "./api-context"
import { TimeZoneProvider } from "./time-zone"
import { useSignedIn } from "./use-signed-in"
import { HistoryView } from "./tracker"

// The filters live in the URL. They're kept in state too, so a change shows at once rather than
// when the URL catches up, and the state follows the URL when it changes from outside, like Back.
// `initial` is what the server read for the URL's filters, so the page starts with its entries.
function HistoryRoute({ initial: fromServer }: { initial?: HistoryData }) {
  const api = useApi()
  const initial = useServerData() ? fromServer : undefined
  // Reports are emailed to the account's address, so they need one.
  const signedIn = useSignedIn()
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const urlKey = searchParams.toString()
  const [seen, setSeen] = useState(urlKey)
  const [query, setQuery] = useState(() => parseHistoryQuery(searchParams))

  if (urlKey !== seen) {
    setSeen(urlKey)
    const fromUrl = parseHistoryQuery(searchParams)
    if (serializeHistoryQuery(fromUrl) !== serializeHistoryQuery(query)) setQuery(fromUrl)
  }

  function change(next: HistoryQuery) {
    const key = serializeHistoryQuery(next)
    setQuery(next)
    setSeen(key)
    // Replace rather than push, so Back leaves the page instead of undoing each filter.
    window.history.replaceState(null, "", key ? `${pathname}?${key}` : pathname)
  }

  // The page shows times in the zone the server read them in, so its HTML matches the first render.
  // Without one, nothing time-based came from the server, and the browser's own zone is used.
  return (
    <TimeZoneProvider timeZone={initial?.timeZone}>
      <HistoryView
        api={api}
        query={query}
        onQueryChange={change}
        onEmailReport={signedIn ? emailHistoryReport : undefined}
        initial={initial?.timeZone ? initial : undefined}
        onWritesSettled={signedIn ? () => void writesSettled() : undefined}
      />
    </TimeZoneProvider>
  )
}

export { HistoryRoute }
