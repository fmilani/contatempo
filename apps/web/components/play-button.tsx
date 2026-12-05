"use client"

import { Button } from "@ui-sdk/react/button"
import Link from "next/link"
import { useSyncExternalStore } from "react"
import { hasSessionCookie, requestStart } from "@/lib/start-intent"
import { PlayIcon } from "./icons"

const subscribe = () => () => {}

// The home page's play button. Signed in, it opens the timer and starts it; signed out, it goes
// to the login page. Which one is read from the session cookie in the browser, so nothing waits
// on the server, and the timer page is prefetched with its data, so it opens at once. The server
// doesn't know, so it renders the timer link; a press before the page hydrates goes there, and
// the proxy sends a signed-out visitor on to the login page.
function PlayButton() {
  const signedIn = useSyncExternalStore(
    subscribe,
    () => hasSessionCookie(document.cookie),
    () => null
  )
  const href = signedIn === false ? "/login" : "/track"

  return (
    <Button
      data-variant="solid"
      className="home-play"
      aria-label={signedIn === false ? "Sign in to start tracking" : "Start tracking"}
      render={
        <Link
          href={href}
          prefetch={signedIn ? true : undefined}
          onNavigate={() => {
            if (href === "/track") requestStart()
          }}
        />
      }
    >
      <PlayIcon />
    </Button>
  )
}

export { PlayButton }
