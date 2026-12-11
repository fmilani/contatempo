"use client"

import { useSyncExternalStore } from "react"


const format = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})

const never = () => () => {}

// "Build Dec 11, 08:55 PM": when the code running was committed, in the reader's own time zone,
// which only the browser knows; the server's copy has the date unformatted, for <time>, and the
// text fills in once the page loads. The commit's hash is in the tooltip.
function BuildDate({
  builtAt = process.env.NEXT_PUBLIC_BUILT_AT ?? "",
  commit = process.env.NEXT_PUBLIC_COMMIT ?? "",
}: {
  builtAt?: string
  commit?: string
}) {
  const shown = useSyncExternalStore(
    never,
    () => (builtAt ? format.format(new Date(builtAt)) : ""),
    () => ""
  )
  if (!builtAt) return null
  return (
    <p className="site-build">
      Build{" "}
      <time dateTime={builtAt} title={commit ? `Commit ${commit}` : undefined}>
        {shown}
      </time>
    </p>
  )
}

export { BuildDate }
