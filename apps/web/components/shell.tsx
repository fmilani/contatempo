"use client"

import { Button } from "@ui-sdk/react/button"
import { OverlayHost } from "@ui-sdk/react/overlays"
import { toast } from "@ui-sdk/react/toast"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState, type ReactNode } from "react"
import { createApi, type Api } from "@/lib/api"
import { TIME_ZONE_COOKIE } from "@/lib/history-query"
import { createLocalApi } from "@/lib/local-api"
import { hasSessionCookie } from "@/lib/session"
import { createClient } from "@/lib/supabase/client"
import { signOutHere } from "@/lib/sign-out"
import { moveToAccount } from "@/lib/sync"
import { writesSettled } from "@/app/actions"
import { ApiProvider } from "./api-context"
import { HistoryIcon, TodayIcon } from "./icons"
import { AccountMenu } from "./account-menu"
import { HeaderTimer } from "./header-timer"
import { TabTitle } from "./tab-title"
import { WebMcp } from "./web-mcp"
import { TrackerProvider, useTrackerStore } from "./timer-slot"
import { UpdateNotice } from "./update-notice"
import { useSignedIn } from "./use-signed-in"

const pages = [
  { href: "/today", label: "Today", Icon: TodayIcon },
  { href: "/history", label: "History", Icon: HistoryIcon },
] as const

const signedInNow = () => typeof document !== "undefined" && hasSessionCookie(document.cookie)

// Every call waits for `first`, so nothing reads the account before this browser's records have
// moved into it.
function after(first: Promise<unknown>, api: Api): Api {
  return Object.fromEntries(
    Object.entries(api).map(([name, call]) => [
      name,
      async (...args: unknown[]) => {
        await first
        return (call as (...args: unknown[]) => unknown)(...args)
      },
    ])
  ) as Api
}

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  // For the header, which the server renders without knowing: the button shows once the browser does.
  const signedIn = useSignedIn()
  // Pages bump this to read again once records moved into the account after they first read.
  const [generation, setGeneration] = useState(0)
  // Where the records live, picked once in the browser from the session cookie: the account when
  // signed in, else this browser. Nothing renders from it, so the server's HTML still matches.
  // Signed in, records tracked here before signing in move into the account first.
  const [{ supabase, api }] = useState(() => {
    const supabase = createClient()
    const local = createLocalApi()
    if (!signedInNow()) return { supabase, api: local as Api }
    const account = createApi(supabase)
    const moving = moveToAccount(local, account).then(
      (count) => {
        if (count === 0) return
        toast.success(`Moved ${count} ${count === 1 ? "entry" : "entries"} from this browser to your account`)
        // The pages read the account, on the server too, before these arrived: they read again,
        // and the server's cached copies of both tabs are cleared.
        setGeneration((current) => current + 1)
        void writesSettled()
      },
      () => {
        // They stay in this browser, and moving tries again on the next visit.
        toast.error("Couldn't move this browser's entries to your account yet. They're kept here.")
      }
    )
    return { supabase, api: after(moving, account) }
  })

  // The server reads the user's days in their time zone, so it needs to know it. The first
  // render before this is set reads UTC days, and the page reads them again in the browser.
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    document.cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`
  }, [])

  return (
    <ApiProvider api={api} serverData={generation === 0}>
      <TrackerProvider api={api}>
      <div className="app-page mx-auto flex w-full max-w-3xl flex-col gap-6 px-4">
        {/* Fixed at the top, so the timer in it is always at hand, with the page scrolling
            under its frosted background. */}
        <header className="app-header">
          <div className="app-header-inner">
            <HeaderTimer />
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
        {/* The pages, as icons in a bar fixed at the bottom centre, within thumb's reach, like
            an app's tab bar. Each is a link named by its page; the current one is filled. */}
        <nav aria-label="Pages" className="page-tabs">
          {pages.map(({ href, label, Icon }) => {
            const current = pathname === href
            return (
              <Button
                key={href}
                // prefetch resolves the page's URL data ahead of the tap, so History's
                // entries, read for its filters, are in the prefetch and the tap shows them at once.
                render={<Link href={href} prefetch />}
                aria-label={label}
                title={label}
                aria-current={current ? "page" : undefined}
              >
                <Icon active={current} />
              </Button>
            )
          })}
        </nav>
        <TabTitle />
        <ShellWebMcp api={api} />
        <div key={generation} className="contents">
          {children}
        </div>
      </div>
      </TrackerProvider>
      <OverlayHost toast={{ "data-agent-hidden": "" } as object} />
      <UpdateNotice />
    </ApiProvider>
  )
}

// Inside the tracker's provider, so the agent's tools read the same timer the header shows.
function ShellWebMcp({ api }: { api: Api }) {
  return <WebMcp api={api} store={useTrackerStore()} />
}

export { Shell }
