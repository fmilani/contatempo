"use client"

import { Button } from "@ui-sdk/react/button"
import { useShortcutHint } from "@ui-sdk/react/shortcuts"
import Link from "next/link"
import { requestStart } from "@/lib/start-intent"
import { PlayIcon } from "./icons"

// The home page's play button: it opens the timer and starts it, signed in or not. Signed out,
// the timer keeps its records in this browser. The timer page is prefetched, with the account's
// data when there's one, so it opens and starts at once.
// S presses it too, from the home page's own shortcut: see HomeToday.
function PlayButton() {
  const hint = useShortcutHint("s")
  return (
    <Button
      data-variant="solid"
      className="home-play"
      aria-label="Start tracking"
      aria-keyshortcuts={hint.ariaKeyshortcuts}
      render={<Link href="/today" prefetch onNavigate={() => requestStart()} />}
    >
      <PlayIcon />
    </Button>
  )
}

export { PlayButton }
