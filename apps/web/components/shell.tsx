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
import { moveToAccount } from "@/lib/sync"
import { writesSettled } from "@/app/actions"
import { ApiProvider } from "./api-context"
import { HistoryIcon, TrackIcon } from "./icons"
import { ThemeToggle } from "./theme-toggle"
import { UpdateNotice } from "./update-notice"
import { useSignedIn } from "./use-signed-in"

const pages = [
  { href: "/track", label: "Track", Icon: TrackIcon },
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
      <div className="app-page mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-6">
        <header className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <Link href="/" className="text-xl font-semibold tracking-tight no-underline">
              contatempo
            </Link>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              {signedIn === false ? (
                <Button render={<Link href="/login" />} title="Keep your entries in an account, on every device">
                  Sign in to sync
                </Button>
              ) : signedIn ? (
                <Button
                  onClick={async () => {
                    await supabase.auth.signOut()
                    // To the home page, with a full load, not a client navigation: the storage is
                    // picked once per load, and the router's cached pages hold the account's data.
                    window.location.replace(new URL("/", window.location.origin))
                  }}
                >
                  Sign out
                </Button>
              ) : null}
            </div>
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
        <div key={generation} className="contents">
          {children}
        </div>
      </div>
      <OverlayHost toast={{ "data-agent-hidden": "" } as object} />
      <UpdateNotice />
    </ApiProvider>
  )
}

export { Shell }
