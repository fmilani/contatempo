"use client"

import { signOutHere } from "@/lib/sign-out"
import { AccountMenu } from "./account-menu"
import { useAppData } from "./app-data"
import { HeaderTimer } from "./header-timer"
import { useSignedIn } from "./use-signed-in"

// The header, fixed at the top: the timer on the left, the account menu on the right. The app's
// pages show both; the home page, which has its own name and timer in the middle, shows only the
// menu, in the same place, so it doesn't move between pages.
function AppHeader({ timer = true }: { timer?: boolean }) {
  const { supabase } = useAppData()
  const signedIn = useSignedIn()
  return (
    // Frosted, with the page scrolling under it, so the timer in it is always at hand.
    <header className="app-header" data-bare={timer ? undefined : ""}>
      <div className="app-header-inner">
        {timer ? <HeaderTimer /> : <span className="flex-1" />}
        <AccountMenu
          supabase={supabase}
          signedIn={signedIn}
          onSignOut={async () => {
            await signOutHere(supabase)
            // To the home page, with a full load, not a client navigation: the storage is
            // picked once per load, and the router's cached pages hold the account's data.
            window.location.replace(new URL("/", window.location.origin))
          }}
        />
      </div>
    </header>
  )
}

export { AppHeader }
