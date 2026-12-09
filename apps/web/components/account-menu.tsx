"use client"

import type { SupabaseClient, User } from "@supabase/supabase-js"
import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar"
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu"
import { usePreference } from "@ui-sdk/react/preferences"
import Link from "next/link"
import { useEffect, useState, useSyncExternalStore } from "react"
import { LogInIcon, LogOutIcon, MoonIcon, SunIcon, UserIcon } from "./icons"
import { theme } from "./theme"

const darkQuery = "(prefers-color-scheme: dark)"

function subscribe(onChange: () => void) {
  const query = window.matchMedia(darkQuery)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

// Who's signed in, as the menu shows them: a name, an email and a picture, from the account's
// profile, which Google fills in. Read in the browser from the session, so the server renders the
// menu without them and they appear a moment after the page loads.
function useProfile(supabase: SupabaseClient, signedIn: boolean | null) {
  const [user, setUser] = useState<User | null>(null)
  useEffect(() => {
    if (!signedIn) return
    let gone = false
    void supabase.auth.getSession().then(({ data }) => {
      if (!gone) setUser(data.session?.user ?? null)
    })
    return () => {
      gone = true
    }
  }, [supabase, signedIn])
  if (!signedIn || !user) return null
  const meta = user.user_metadata as { full_name?: string; name?: string; avatar_url?: string; picture?: string }
  const email = user.email ?? ""
  return {
    name: meta.full_name ?? meta.name ?? email.split("@")[0] ?? "",
    email,
    picture: meta.avatar_url ?? meta.picture,
  }
}

// One or two letters for when there's no picture, or while it loads.
function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? "").slice(0, 2)
  return letters.toUpperCase()
}

// The account menu at the top right: the user's picture, which opens the theme choice and signing
// in or out. Signed out, a plain person icon stands in for the picture.
function AccountMenu({
  supabase,
  signedIn,
  onSignOut,
}: {
  supabase: SupabaseClient
  signedIn: boolean | null
  onSignOut: () => Promise<void>
}) {
  const profile = useProfile(supabase, signedIn)
  const { value } = usePreference(theme)
  const systemDark = useSyncExternalStore(subscribe, () => window.matchMedia(darkQuery).matches, () => false)
  // The item offers the theme the page isn't showing: dark on a light page, light on a dark one.
  const showingDark = systemDark !== (value === "inverted")

  return (
    <Menu
      onAction={(action) => {
        if (action === "sign-out") return onSignOut()
        // Showing dark now: back to the system's light, or away from it. Likewise for light.
        if (action === "theme") theme.set(value === "inverted" ? "system" : "inverted")
      }}
    >
      <MenuTrigger
        className="account-trigger"
        aria-label={profile ? `Account: ${profile.name}` : "Account"}
        title={profile ? profile.email : "Account"}
      >
        <Avatar className="account-avatar">
          {profile?.picture ? (
            // Google's pictures refuse requests that send this site's address as the referrer.
            <AvatarImage src={profile.picture} alt="" referrerPolicy="no-referrer" />
          ) : null}
          <AvatarFallback aria-hidden="true">
            {profile ? initials(profile.name) : <UserIcon />}
          </AvatarFallback>
        </Avatar>
      </MenuTrigger>
      <MenuContent align="end" sideOffset={6} className="account-menu">
        {profile ? (
          <>
            <div className="account-who">
              <span className="account-name">{profile.name}</span>
              {profile.email !== profile.name ? (
                <span className="account-email">{profile.email}</span>
              ) : null}
            </div>
            <MenuSeparator />
          </>
        ) : null}
        {/* Names the theme it switches to, and stays open so the change can be seen and undone. */}
        <MenuItem value="theme" closeOnSelect={false}>
          <MenuItemIcon>{showingDark ? <SunIcon /> : <MoonIcon />}</MenuItemIcon>
          {showingDark ? "Light theme" : "Dark theme"}
        </MenuItem>
        <MenuSeparator />
        {signedIn ? (
          <MenuItem value="sign-out">
            <MenuItemIcon>
              <LogOutIcon />
            </MenuItemIcon>
            Sign out
          </MenuItem>
        ) : (
          <MenuItem render={<Link href="/login" />}>
            <MenuItemIcon>
              <LogInIcon />
            </MenuItemIcon>
            Sign in to sync
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  )
}

export { AccountMenu, initials }
