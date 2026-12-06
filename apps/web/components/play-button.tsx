"use client"

import { Button } from "@ui-sdk/react/button"
import Link from "next/link"
import { requestStart } from "@/lib/start-intent"
import { PlayIcon } from "./icons"

// The home page's play button: it opens the timer and starts it, signed in or not. Signed out,
// the timer keeps its records in this browser. The timer page is prefetched, with the account's
// data when there's one, so it opens and starts at once.
function PlayButton() {
  return (
    <Button
      data-variant="solid"
      className="home-play"
      aria-label="Start tracking"
      render={<Link href="/track" prefetch onNavigate={() => requestStart()} />}
    >
      <PlayIcon />
    </Button>
  )
}

export { PlayButton }
