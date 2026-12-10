"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import type { Entry, Label } from "@/lib/api"
import { readableDescription } from "@/lib/description"
import { durationOf, formatClock } from "@/lib/time"
import { useTimerState } from "./timer-slot"

// The running timer at the front of the browser tab's title, so it shows from another tab or
// window: "● 0:42:13 API review · History · contatempo". Idle, the title is the page's own, as
// Next sets it.
//
// Next sets the title on every navigation, so the page's own title is read back after each one,
// and the time put in front of it again.
const MARK = "● "
const SEPARATOR = " · "

// The clock, read in the browser only: the page is prerendered, where the time isn't the visit's.
// Nothing shows until it's read, since the title is only set once the page knows its own.
function useTicking(on: boolean) {
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (!on) return
    const tick = () => setNow(Date.now())
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [on])
  return now
}

// The timer's part of the title, or null when idle. Seconds tick: a tab title is small, but this
// is what people glance at.
export function timerTitle(running: Entry | null, labels: Map<string, Label>, now: number) {
  if (!running) return null
  const description = readableDescription(running.description, labels).trim()
  const time = formatClock(durationOf(running, now))
  return `${MARK}${time}${description ? ` ${description}` : ""}`
}

function TabTitle() {
  const timer = useTimerState()
  const running = timer?.known ? timer.running : null
  const now = useTicking(running !== null)
  const byId = new Map((timer?.labels ?? []).map((label) => [label.id, label]))
  const prefix = now ? timerTitle(running, byId, now) : null

  // The page's own title, as Next last set it, kept apart from what's put in front of it. Next
  // changes <title> on every navigation; watching it catches that.
  const pageTitle = useSyncExternalStore(subscribeTitle, readPageTitle, () => null)

  // Read the page's title as it is now, not as it was when this rendered: Next may have set the
  // new page's since, as on the first page after the home page, and writing the older one would
  // undo it. Idle, a title without the timer is left alone.
  useEffect(() => {
    if (pageTitle === null) return
    const own = stripTimer(document.title)
    const next = prefix ? `${prefix}${SEPARATOR}${own}` : own
    if (document.title !== next) setTitle(next)
  }, [prefix, pageTitle])

  return null
}

// Changes the title's text in place. Setting document.title would swap <title>'s text node for a
// new one, and React, which renders Next's title, keeps the old node: Next's next title, like
// Track's after the home page, would then go to a node no longer on the page, and never show.
function setTitle(text: string) {
  const node = document.querySelector("title")?.firstChild
  if (node?.nodeType === Node.TEXT_NODE && node.parentNode?.childNodes.length === 1) {
    node.nodeValue = text
  } else {
    document.title = text
  }
}

function subscribeTitle(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.head, { childList: true, characterData: true, subtree: true })
  return () => observer.disconnect()
}

const readPageTitle = () => stripTimer(document.title)

// The page's own title from one that may have the timer in front: everything after the first
// separator, when it starts with the mark.
function stripTimer(title: string) {
  if (!title.startsWith(MARK)) return title
  const at = title.indexOf(SEPARATOR)
  return at === -1 ? title : title.slice(at + SEPARATOR.length)
}

export { TabTitle, stripTimer }
