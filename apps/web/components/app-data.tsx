"use client"

import { toast } from "@ui-sdk/react/toast"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createContext, use, useEffect, useState, type ReactNode } from "react"
import { writesSettled } from "@/app/actions"
import { createApi, type Api } from "@/lib/api"
import { TIME_ZONE_COOKIE } from "@/lib/history-query"
import { createLocalApi } from "@/lib/local-api"
import { hasSessionCookie } from "@/lib/session"
import { createClient } from "@/lib/supabase/client"
import { moveToAccount } from "@/lib/sync"
import { ApiProvider } from "./api-context"
import { TrackerProvider } from "./timer-slot"

type AppData = { supabase: SupabaseClient; generation: number }

const AppDataContext = createContext<AppData | null>(null)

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

// Where the records live, and the one store of the labels and the running timer, for every page:
// the home page and the app's alike, so a timer stopped on one is stopped on the others. It sits
// in the root layout, above them all, so it lasts across navigations.
//
// The records are in the account when signed in, else in this browser, picked once per load from
// the session cookie. Nothing renders from it, so the server's HTML still matches. Signed in,
// records tracked here before signing in move into the account first.
function AppData({ children }: { children: ReactNode }) {
  // Pages bump this to read again once records moved into the account after they first read.
  const [generation, setGeneration] = useState(0)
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
    <AppDataContext value={{ supabase, generation }}>
      <ApiProvider api={api} serverData={generation === 0}>
        <TrackerProvider api={api}>{children}</TrackerProvider>
      </ApiProvider>
    </AppDataContext>
  )
}

function useAppData() {
  const data = use(AppDataContext)
  if (!data) throw new Error("useAppData must be used inside AppData")
  return data
}

export { AppData, useAppData }
