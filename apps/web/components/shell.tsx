"use client"

import { Button } from "@ui-sdk/react/button"
import { OverlayHost } from "@ui-sdk/react/overlays"
import Link from "next/link"
import { usePathname } from "next/navigation"
import type { ReactNode } from "react"
import { signOutHere } from "@/lib/sign-out"
import type { Api } from "@/lib/api"
import { useApi } from "./api-context"
import { useAppData } from "./app-data"
import { HistoryIcon, TodayIcon } from "./icons"
import { AccountMenu } from "./account-menu"
import { HeaderTimer } from "./header-timer"
import { TabTitle } from "./tab-title"
import { WebMcp } from "./web-mcp"
import { useTrackerStore } from "./timer-slot"
import { UpdateNotice } from "./update-notice"
import { useSignedIn } from "./use-signed-in"

const pages = [
  { href: "/today", label: "Today", Icon: TodayIcon },
  { href: "/history", label: "History", Icon: HistoryIcon },
] as const

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  // For the header, which the server renders without knowing: the button shows once the browser does.
  const signedIn = useSignedIn()
  const { supabase, generation } = useAppData()
  const api = useApi()

  return (
    <>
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
      <OverlayHost toast={{ "data-agent-hidden": "" } as object} />
      <UpdateNotice />
    </>
  )
}

// Inside the tracker's provider, so the agent's tools read the same timer the header shows.
function ShellWebMcp({ api }: { api: Api }) {
  return <WebMcp api={api} store={useTrackerStore()} />
}

export { Shell }
