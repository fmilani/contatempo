"use client"

import { Button } from "@ui-sdk/react/button"
import { OverlayHost } from "@ui-sdk/react/overlays"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState, type ReactNode } from "react"
import { createApi } from "@/lib/api"
import { TIME_ZONE_COOKIE } from "@/lib/history-query"
import { createClient } from "@/lib/supabase/client"
import { ApiProvider } from "./api-context"
import { ThemeToggle } from "./theme-toggle"

const pages = [
  { href: "/track", label: "Track" },
  { href: "/history", label: "History" },
] as const

function Shell({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [{ api, supabase }] = useState(() => {
    const supabase = createClient()
    return { supabase, api: createApi(supabase) }
  })

  // The server reads the user's days in their time zone, so it needs to know it. The first
  // render before this is set reads UTC days, and the page reads them again in the browser.
  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    document.cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`
  }, [])

  return (
    <ApiProvider api={api}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
        <header className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xl font-semibold tracking-tight">contatempo</span>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <Button
                onClick={async () => {
                  await supabase.auth.signOut()
                  router.push("/login")
                }}
              >
                Sign out
              </Button>
            </div>
          </div>
          <nav aria-label="Pages" className="page-tabs">
            {pages.map((page) => (
              <Button
                key={page.href}
                // prefetch resolves the page's URL data ahead of the tap, so History's
                // entries, read for its filters, are in the prefetch and the tap shows them at once.
                render={<Link href={page.href} prefetch />}
                aria-current={pathname === page.href ? "page" : undefined}
              >
                {page.label}
              </Button>
            ))}
          </nav>
        </header>
        {children}
      </div>
      <OverlayHost toast={{ "data-agent-hidden": "" } as object} />
    </ApiProvider>
  )
}

export { Shell }
