"use client"

import { OverlayHost } from "@ui-sdk/react/overlays"
import Link from "next/link"
import { useState } from "react"
import { signOutHere } from "@/lib/sign-out"
import { createClient } from "@/lib/supabase/client"
import { AccountMenu, useProfile } from "./account-menu"
import { useSignedIn } from "./use-signed-in"

// The home page's corner: the same account menu as the app's header, so a visitor sees at once
// whether they're signed in, and as whom, and can sign out or switch the theme from here too.
// The page is prerendered, so this fills in once the browser has read its session cookie.
function HomeAccount() {
  const [supabase] = useState(createClient)
  const signedIn = useSignedIn()
  return (
    <div className="home-account">
      <AccountMenu
        supabase={supabase}
        signedIn={signedIn}
        onSignOut={async () => {
          await signOutHere(supabase)
          // A full load, so the page reads signed out from the start.
          window.location.replace(new URL("/", window.location.origin))
        }}
      />
      <OverlayHost />
    </div>
  )
}

// Under the play button: where the tracking goes. Signed in, the account's name; signed out, that
// it stays in this browser, and a way to sign in. Blank until the browser knows, so it doesn't
// flash the wrong one.
function HomeStatus() {
  const [supabase] = useState(createClient)
  const signedIn = useSignedIn()
  const profile = useProfile(supabase, signedIn)
  if (signedIn === null || (signedIn && !profile)) return <p className="home-status" aria-hidden="true" />
  if (profile) {
    return (
      <p className="home-status">
        Signed in as <strong>{profile.name}</strong>
        {profile.email && profile.email !== profile.name ? (
          <span className="home-status-email"> · {profile.email}</span>
        ) : null}
      </p>
    )
  }
  return (
    <p className="home-status">
      Not signed in, so it stays in this browser.{" "}
      <Link href="/login" className="whitespace-nowrap">
        Sign in to sync
      </Link>
    </p>
  )
}

export { HomeAccount, HomeStatus }
