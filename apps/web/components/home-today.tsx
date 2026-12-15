"use client"

import { Button } from "@ui-sdk/react/button"
import { useShortcut, useShortcutHint } from "@ui-sdk/react/shortcuts"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import type { Api } from "@/lib/api"
import { requestStart } from "@/lib/start-intent"
import { dateKey, durationOf, formatClock, formatDuration, rangeToInstants } from "@/lib/time"
import { useApi } from "./api-context"
import { DescriptionText } from "./description-input"
import { HistoryIcon, StopIcon, TodayIcon } from "./icons"
import { PlayButton } from "./play-button"
import { useTimerState, useTrackerStore } from "./timer-slot"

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

// Today's finished time, and whether anything was ever tracked here, which decides between the
// total and a first-visit hint. Read when the page is shown, again when it comes back into view,
// and again when the running timer changes, since stopping one adds to today.
function useToday(api: Api, runningId: string | null) {
  const [today, setToday] = useState<{ finished: number; tracked: boolean } | null>(null)
  useEffect(() => {
    let gone = false
    const read = async () => {
      const day = dateKey(new Date())
      const { from, to } = rangeToInstants([day, day])
      try {
        const [entries, newest] = await Promise.all([
          api.listEntries({ from, to, labelIds: [] }),
          api.listEntries({ labelIds: [], limit: 1 }),
        ])
        const finished = entries.reduce((sum, entry) => sum + durationOf(entry), 0)
        if (!gone) setToday({ finished, tracked: newest.length > 0 })
      } catch {
        // Offline: the page still has its play button.
      }
    }
    void read()
    const onVisible = () => document.visibilityState === "visible" && void read()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      gone = true
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [api, runningId])
  return today
}

// The play button, or, while a timer runs, the timer: its time, what it's for, Stop, and Open to
// go to Today. Under it, today's total, counting with the timer. Then the app's two pages. The
// timer is the app's one store's, the same the app's header shows, so stopping it here stops it
// there, and S works the same on every page.
function HomeToday() {
  const api = useApi()
  const store = useTrackerStore()
  const timer = useTimerState()
  // The store already knows the timer when coming from the app; on a first visit it reads it now.
  useEffect(() => {
    void store.refresh()
  }, [store])
  const running = timer?.known ? timer.running : null
  const today = useToday(api, running?.id ?? null)
  // A running timer that started before today counts only from midnight.
  const now = useClock(running !== null)
  const midnight = new Date(now)
  midnight.setHours(0, 0, 0, 0)
  const runningToday = running
    ? durationOf({ ...running, startedAt: new Date(Math.max(Date.parse(running.startedAt), midnight.getTime())).toISOString() }, now)
    : 0
  const total = (today?.finished ?? 0) + runningToday
  const byId = new Map((timer?.labels ?? []).map((label) => [label.id, label]))
  const ready = timer?.known === true && today !== null

  // S, as everywhere in the app: starts a timer, going to Today as the play button does, or stops
  // the one running. Only once the page knows which: before that, S does nothing. It reads the
  // store at the key press, not this render, so a stop a moment ago is already counted.
  const router = useRouter()
  useShortcut(
    "s",
    () => {
      if (store.get().running) return store.stop()
      requestStart()
      router.push("/today")
    },
    { description: "Start or stop the timer", when: () => store.get().known }
  )
  const hint = useShortcutHint("s")
  // useShortcutHint wraps the keys in invisible direction marks, which show as boxes.
  const key = hint.text.replace(/[\u2066-\u2069]/g, "")

  return (
    <>
      {/* The play button or the timer, in one place as tall as the timer: with the button, an
          unseen copy of the timer holds the height, so the page doesn't move when one takes the
          other's place. A copy rather than a fixed height, so it follows the font and its size. */}
      <div className="home-control">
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
                onClick={() => store.stop()}
              >
                <StopIcon />
                Stop
              </Button>
              <Button render={<Link href="/today" prefetch />}>Open</Button>
            </span>
          </section>
        ) : (
          <>
            <PlayButton />
            <TimerShape />
          </>
        )}
      </div>
      {/* Its line is kept while today is read, so the page doesn't shift when it fills in. Before
          anything was ever tracked here, it says how to start instead. The key hint is for a
          keyboard: screen readers have it from the button's aria-keyshortcuts. */}
      <p className="home-total" aria-live="polite">
        {ready && now ? (
          today.tracked || running ? (
            <>
              <strong>{formatDuration(total)}</strong> today
            </>
          ) : (
            "Press play to start tracking."
          )
        ) : null}
      </p>
      <p className="home-key" aria-hidden="true">
        or press <kbd>{key}</kbd> to{" "}
        <span className="home-key-verb" data-other={running ? "start" : "stop"}>
          <span>{running ? "stop" : "start"}</span>
        </span>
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

// The running timer's shape, unseen and out of reach: the clock, a line of text and the buttons,
// at the size the real ones take, to hold their room while the play button shows. Its class isn't
// .home-timer, which means a running timer to whatever looks for one, like the smoke test.
function TimerShape() {
  return (
    <div className="home-timer-shape" aria-hidden="true" inert>
      <span className="home-timer-clock">
        <span className="live-dot" />
        0:00:00
      </span>
      <span className="home-timer-text">{"\u00a0"}</span>
      <span className="home-timer-actions">
        <Button data-variant="solid" className="home-timer-stop" tabIndex={-1}>
          <StopIcon />
          Stop
        </Button>
        <Button tabIndex={-1}>Open</Button>
      </span>
    </div>
  )
}

export { HomeToday }
