"use client"

import { Button } from "@ui-sdk/react/button"
import { useShortcut, useShortcutHint } from "@ui-sdk/react/shortcuts"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { writesSettled } from "@/app/actions"
import { createApi, type Api, type Entry, type Label } from "@/lib/api"
import { createLocalApi } from "@/lib/local-api"
import { requestStart } from "@/lib/start-intent"
import { createClient } from "@/lib/supabase/client"
import { dateKey, durationOf, formatClock, formatDuration, rangeToInstants } from "@/lib/time"
import { DescriptionText } from "./description-input"
import { HistoryIcon, StopIcon, TodayIcon } from "./icons"
import { PlayButton } from "./play-button"
import { useSignedIn } from "./use-signed-in"

// `tracked` is whether anything was ever tracked here, which decides between today's total and a
// first-visit hint.
type Day = { running: Entry | null; labels: Label[]; finished: number; tracked: boolean }

// The time, ticking each second while a timer runs. Read in the browser only: the page is
// prerendered, where the time isn't the visit's. 0 until then, which shows nothing time-based.
function useClock(ticking: boolean) {
  const [now, setNow] = useState(0)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0)
    if (!ticking) return () => clearTimeout(first)
    const interval = setInterval(tick, 1000)
    return () => {
      clearTimeout(first)
      clearInterval(interval)
    }
  }, [ticking])
  return now
}

// What the home page shows of today: the running timer, if any, and how much was tracked. Read in
// the browser, where the records are, from the account or this browser, so the page itself stays
// prerendered and the same for everyone. Read again when the page comes back into view.
function useDay(api: Api | null) {
  const [day, setDay] = useState<Day | null>(null)
  useEffect(() => {
    if (!api) return
    let gone = false
    const read = async () => {
      const today = dateKey(new Date())
      const { from, to } = rangeToInstants([today, today])
      try {
        const [running, labels, entries, newest] = await Promise.all([
          api.getRunning(),
          api.listLabels(),
          api.listEntries({ from, to, labelIds: [] }),
          api.listEntries({ labelIds: [], limit: 1 }),
        ])
        const finished = entries.reduce((sum, entry) => sum + durationOf(entry), 0)
        const tracked = running !== null || newest.length > 0
        if (!gone) setDay({ running, labels, finished, tracked })
      } catch {
        // Offline or signed out meanwhile: the page still has its play button.
      }
    }
    void read()
    const onVisible = () => document.visibilityState === "visible" && void read()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      gone = true
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [api])
  return [day, setDay] as const
}

// The play button, or, while a timer runs, the timer: its time, what it's for, Stop, and Open to
// go to Today. Under it, today's total, counting with the timer. Then the app's two pages.
function HomeToday() {
  const signedIn = useSignedIn()
  // Where the records are, once the browser knows: the account, or this browser. Each is made
  // the first time it's needed, and kept.
  const [apis] = useState<{ account?: Api; local?: Api }>({})
  const api =
    signedIn === null
      ? null
      : signedIn
        ? (apis.account ??= createApi(createClient()))
        : (apis.local ??= createLocalApi())
  const [day, setDay] = useDay(api)
  const running = day?.running ?? null
  // A running timer that started before today counts only from midnight.
  const now = useClock(running !== null)
  const midnight = new Date(now)
  midnight.setHours(0, 0, 0, 0)
  const runningToday = running
    ? durationOf({ ...running, startedAt: new Date(Math.max(Date.parse(running.startedAt), midnight.getTime())).toISOString() }, now)
    : 0
  const total = (day?.finished ?? 0) + runningToday
  const byId = new Map((day?.labels ?? []).map((label) => [label.id, label]))

  // S, as everywhere in the app: starts a timer, going to Today as the play button does, or stops
  // the one running. Only once the page knows which: before that, S does nothing.
  const router = useRouter()
  useShortcut(
    "s",
    () => {
      if (running) return void stop()
      requestStart()
      router.push("/today")
    },
    { description: "Start or stop the timer", when: () => day !== null }
  )
  const hint = useShortcutHint("s")
  // useShortcutHint wraps the keys in invisible direction marks, which show as boxes.
  const key = hint.text.replace(/[\u2066-\u2069]/g, "")

  async function stop() {
    if (!api || !running) return
    const at = new Date().toISOString()
    const ran = durationOf(running, Date.parse(at))
    setDay((current) => current && { ...current, running: null, finished: current.finished + Math.min(ran, runningToday) })
    try {
      await api.stopTimer(at)
      if (signedIn) void writesSettled()
    } catch {
      // Put it back as it was: the timer is still running.
      setDay((current) => current && { ...current, running, finished: day?.finished ?? 0 })
    }
  }

  return (
    <>
      {running && now ? (
        <section aria-label="Timer" className="home-timer">
          <span className="home-timer-clock">
            <span aria-hidden="true" className="live-dot" />
            <span role="timer" aria-label="Elapsed time">
              {formatClock(durationOf(running, now))}
            </span>
          </span>
          <span className="home-timer-text">
            {running.description.trim() ? (
              <DescriptionText description={running.description} labels={byId} />
            ) : (
              <span className="text-(--ui-muted-foreground)">No description</span>
            )}
          </span>
          <span className="home-timer-actions">
            <Button
              data-variant="solid"
              className="home-timer-stop"
              aria-keyshortcuts={hint.ariaKeyshortcuts}
              onClick={stop}
            >
              <StopIcon />
              Stop
            </Button>
            <Button render={<Link href="/today" prefetch />}>Open</Button>
          </span>
        </section>
      ) : (
        <PlayButton />
      )}
      {/* Its line is kept while today is read, so the page doesn't shift when it fills in. Before
          anything was ever tracked here, it says how to start instead. The key hint is for a
          keyboard: screen readers have it from the button's aria-keyshortcuts. */}
      <p className="home-total" aria-live="polite">
        {day && now ? (
          day.tracked ? (
            <>
              <strong>{formatDuration(total)}</strong> today
            </>
          ) : (
            "Press play to start tracking."
          )
        ) : null}
      </p>
      <p className="home-key" aria-hidden="true">
        or press <kbd>{key}</kbd> to {running ? "stop" : "start"}
      </p>
      <nav aria-label="Pages" className="home-pages">
        <Button render={<Link href="/today" prefetch />}>
          <TodayIcon />
          Today
        </Button>
        <Button render={<Link href="/history" prefetch />}>
          <HistoryIcon />
          History
        </Button>
      </nav>
    </>
  )
}

export { HomeToday }
