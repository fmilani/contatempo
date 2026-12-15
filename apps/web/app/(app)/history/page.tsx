import type { Metadata } from "next"
import { Suspense } from "react"
import { HistoryRoute } from "@/components/history-route"
import { HistoryLoading } from "@/components/tracker"
import { serializeHistoryQuery, parseHistoryQuery } from "@/lib/history-query"
import { getHistoryData } from "@/lib/server/history"

export const metadata: Metadata = { title: "History" }

// The entries are read on the server, for the filters in the URL, and cached per user in the
// browser, so the tab can be prefetched with them. Only they wait behind the fallback.
export default function HistoryPage({ searchParams }: PageProps<"/history">) {
  return (
    // The page's top as it will be, so nothing moves when the entries come.
    <Suspense fallback={<HistoryLoading />}>
      <History searchParams={searchParams} />
    </Suspense>
  )
}

async function History({ searchParams }: Pick<PageProps<"/history">, "searchParams">) {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(await searchParams)) {
    for (const each of [value ?? []].flat()) params.append(name, each)
  }
  const data = await getHistoryData(serializeHistoryQuery(parseHistoryQuery(params)))
  return <HistoryRoute initial={data} />
}
