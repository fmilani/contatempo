"use client"

import { toast } from "@ui-sdk/react/toast"
import { useEffect } from "react"
import { isNewer, liveVersion, loadedVersion } from "@/lib/version"

const reloadPage = () => window.location.reload()

// How often an open page checks for a new version, besides when it comes back into view.
const CHECK_EVERY = 5 * 60_000

// Says when a newer version of the app is out than the one this page loaded, so it can be
// reloaded. Checks when the page comes back into view and every few minutes while it's open, off
// the critical path: the first check waits for the page to settle. Shown once per new version.
function UpdateNotice({
  loaded = loadedVersion,
  check = liveVersion,
  reload = reloadPage,
  firstCheckAfter = 10_000,
}: {
  loaded?: string
  check?: () => Promise<string | null>
  reload?: () => void
  firstCheckAfter?: number
}) {
  useEffect(() => {
    let shown: string | null = null
    let checking = false

    async function look() {
      if (checking || document.visibilityState !== "visible") return
      checking = true
      const live = await check()
      checking = false
      if (!isNewer(loaded, live) || live === shown) return
      shown = live
      toast("A new version of contatempo is available", {
        id: "update",
        duration: Infinity,
        action: {
          label: "Reload",
          // Leaving the page saves what's being typed, as when focus leaves a field.
          onAction: () => {
            ;(document.activeElement as HTMLElement | null)?.blur()
            reload()
          },
        },
        cancel: { label: "Later" },
      })
    }

    const first = setTimeout(look, firstCheckAfter)
    const every = setInterval(look, CHECK_EVERY)
    const onVisible = () => void look()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      clearTimeout(first)
      clearInterval(every)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [loaded, check, reload, firstCheckAfter])

  return null
}

export { UpdateNotice }
