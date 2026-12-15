"use client"

import type { SupabaseClient, User } from "@supabase/supabase-js"
import type { ColorSchemeValue } from "@ui-sdk/core"
import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar"
import { Button } from "@ui-sdk/react/button"
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover"
import { Meter, MeterIndicator, MeterLabel, MeterTrack, MeterValue } from "@ui-sdk/react/meter"
import { usePreference } from "@ui-sdk/react/preferences"
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control"
import Link from "next/link"
import { useCallback, useEffect, useId, useState } from "react"
import { LogInIcon, LogOutIcon, MonitorIcon, MoonIcon, SunIcon, TagIcon, UserIcon } from "./icons"
import { REPORTS_PER_MONTH, reportsResetOn } from "@/lib/report"
import { colorScheme } from "./theme"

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

// How many reports the user can still email this month. Read once the page loads, so the menu
// opens with it rather than growing under the pointer, and again each time it opens, so a report
// sent since shows. Null until the first read, or when it fails.
function useReportsLeft(supabase: SupabaseClient, signedIn: boolean | null) {
  const [left, setLeft] = useState<number | null>(null)
  const refresh = useCallback(() => {
    if (!signedIn) return () => {}
    let gone = false
    void supabase.rpc("report_sends_left").then(({ data, error }) => {
      if (!gone && !error && typeof data === "number") setLeft(data)
    })
    return () => {
      gone = true
    }
  }, [supabase, signedIn])
  useEffect(refresh, [refresh])
  return { left: signedIn ? left : null, refresh }
}

// "January 1", in the reader's language, for the 1st of the month the reports start over.
function formatResetDay(now: Date) {
  return new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", timeZone: "UTC" }).format(
    reportsResetOn(now)
  )
}

function ReportsLeft({ left }: { left: number }) {
  return (
    <div className="account-reports">
      <Meter
        value={left}
        max={REPORTS_PER_MONTH}
        getValueLabel={(value) => `${value} of ${REPORTS_PER_MONTH} left this month`}
      >
        <MeterLabel>Email reports</MeterLabel>
        <MeterValue>
          {left} of {REPORTS_PER_MONTH} left
        </MeterValue>
        <MeterTrack>
          <MeterIndicator />
        </MeterTrack>
      </Meter>
      <span className="account-reports-hint">
        {left === 0 ? "None left this month. " : ""}Starts over on {formatResetDay(new Date())}.
      </span>
    </div>
  )
}

// One or two letters for when there's no picture, or while it loads.
function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? "").slice(0, 2)
  return letters.toUpperCase()
}

// The account menu at the top right: the user's picture, which opens who's signed in, the theme
// and signing in or out. Signed out, a plain person icon stands in for the picture. A popover, not
// a menu: a menu may only hold menu items, and the theme is a choice of three.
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
  const { value } = usePreference(colorScheme)
  const themeLabel = useId()
  const reports = useReportsLeft(supabase, signedIn)

  return (
    <Popover
      onOpenChange={(open) => {
        if (open) reports.refresh()
      }}
    >
      <PopoverTrigger
        className="account-trigger"
        aria-label={profile ? `Account: ${profile.name}` : "Account"}
        title={profile ? profile.email : "Account"}
      >
        {/* The button is named for the account; the picture is decoration, hidden from screen
            readers and agents, so it isn't a second, nameless control. */}
        <Avatar className="account-avatar" aria-hidden="true">
          {profile?.picture ? (
            // Google's pictures refuse requests that send this site's address as the referrer.
            <AvatarImage src={profile.picture} alt="" referrerPolicy="no-referrer" />
          ) : null}
          <AvatarFallback aria-hidden="true">
            {profile ? initials(profile.name) : <UserIcon />}
          </AvatarFallback>
        </Avatar>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="account-menu">
        {profile ? (
          <div className="account-who">
            <PopoverTitle className="account-name">{profile.name}</PopoverTitle>
            {profile.email !== profile.name ? (
              <PopoverDescription className="account-email">{profile.email}</PopoverDescription>
            ) : null}
          </div>
        ) : (
          <PopoverTitle className="sr-only">Account</PopoverTitle>
        )}
        <div className="account-links">
          <PopoverClose className="account-action" render={<Link href="/labels" />}>
            <TagIcon />
            Labels
          </PopoverClose>
        </div>
        {reports.left !== null ? <ReportsLeft left={reports.left} /> : null}
        <div className="account-theme">
          <span id={themeLabel} className="account-theme-label">
            Theme
          </span>
          <SegmentedControl<ColorSchemeValue>
            aria-labelledby={themeLabel}
            value={value}
            onValueChange={(next, details) => {
              if (next) colorScheme.set(next, { reason: "press", event: details.event })
            }}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="light">
              <SunIcon />
              Light
            </SegmentedControlItem>
            <SegmentedControlItem value="dark">
              <MoonIcon />
              Dark
            </SegmentedControlItem>
            <SegmentedControlItem value="system">
              <MonitorIcon />
              System
            </SegmentedControlItem>
          </SegmentedControl>
        </div>
        <div className="account-actions">
          {signedIn ? (
            <Button className="account-action" onClick={onSignOut} pendingAnnouncement="Signing out">
              <LogOutIcon />
              Sign out
            </Button>
          ) : (
            <Button className="account-action" render={<Link href="/login" />}>
              <LogInIcon />
              Sign in to sync
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export { AccountMenu, initials, useProfile }
