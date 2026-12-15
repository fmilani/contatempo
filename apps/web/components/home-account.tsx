"use client"

import { OverlayHost } from "@ui-sdk/react/overlays"
import Link from "next/link"
import { useProfile } from "./account-menu"
import { AppHeader } from "./app-header"
import { useAppData } from "./app-data"
import { useSignedIn } from "./use-signed-in"

// The home page's top: the app's header with only the account menu, in the same place as on every
// other page, so a visitor sees at once whether they're signed in, and as whom, and can sign out or
// switch the theme from here too. The page is prerendered, so the menu fills in once the browser
// has read its session cookie.
function HomeAccount() {
  return (
    <>
      <AppHeader timer={false} />
      <OverlayHost />
    </>
  )
}

// Under the play button: where the tracking goes. Signed in, the account's name; signed out, that
// it stays in this browser, and a way to sign in. Blank until the browser knows, so it doesn't
// flash the wrong one.
function HomeStatus() {
  const { supabase } = useAppData()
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
      Not signed in<span className="home-status-why">, so it stays in this browser</span>.{" "}
      <Link href="/login" className="whitespace-nowrap">
        Sign in to sync
      </Link>
    </p>
  )
}

export { HomeAccount, HomeStatus }
