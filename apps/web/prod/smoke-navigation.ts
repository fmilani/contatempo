// Checks that move between pages as a person does, in one page load: links, Back, S, Stop and
// play, never a reload. Next keeps pages you leave mounted and hidden, and shows them again on the
// way back, so a page reached this way can hold state a fresh load wouldn't; the bugs this caught
// only showed there. Each step checks what's on screen (hidden pages are still in the document, so
// only what's visible counts) and what the server has, through the test account's own session.

type Tools = {
  open: (path: string) => Promise<void>
  tool: <T = Record<string, unknown>>(name: string, input?: unknown) => T
  evaluate: <T>(script: string) => T
  browser: (...args: string[]) => string
  check: (name: string, ok: boolean, detail?: unknown) => void
  sleep: (ms: number) => Promise<void>
  serverRunning: () => Promise<boolean>
}

type Seen = { path: string; running: boolean; focus: string | null }

const NOWHERE: Seen = { path: "", running: false, focus: null }

// What's on screen: the page, whether it shows a running timer, in the header or on the home
// page, and what has focus. Mid-navigation the page can't answer: that reads as nowhere yet.
const seen = (t: Tools) =>
  t.evaluate<Seen | null>(`(() => ({
    path: location.pathname,
    running: [...document.querySelectorAll(".header-timer, .home-timer")].some((e) => e.checkVisibility()),
    focus: document.activeElement?.getAttribute("aria-label") ?? null,
  }))()`) ?? NOWHERE

// Clicks what's on screen, a link or a button, by selector: a hidden page's copy doesn't count.
function click(t: Tools, selector: string) {
  return t.evaluate<boolean>(`(() => {
    const target = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.checkVisibility())
    if (!target) return false
    target.click()
    return true
  })()`)
}

// Waits until the screen shows `want`, up to a few seconds: a click starts a client navigation
// and a write, which land a moment later.
async function until(t: Tools, want: (now: Seen) => boolean) {
  let now = seen(t)
  for (let i = 0; i < 16 && !want(now); i++) {
    await t.sleep(250)
    now = seen(t)
  }
  return now
}

// The server's answer, from the account, not the screen: a write lands a moment after the click,
// so it's asked a few times for the one wanted.
async function serverRunning(t: Tools, want: boolean) {
  let running = await t.serverRunning()
  for (let i = 0; i < 12 && running !== want; i++) {
    await t.sleep(250)
    running = await t.serverRunning()
  }
  return running
}

const press = (t: Tools, key: string) => t.browser("press", key)
const back = (t: Tools) => t.browser("back")
// A key press goes to the page, not into a field a step left focused.
const blur = (t: Tools) => t.evaluate("(() => { document.activeElement?.blur?.(); return 1 })()")

export async function run(t: Tools) {
  // One page load, from Today, with nothing running: everything after this is client navigation.
  await t.open("/today")
  t.tool("stop_timer")
  await until(t, (now) => !now.running)
  await serverRunning(t, false)

  const step = async (name: string, act: () => unknown, want: Partial<Seen> & { server?: boolean }) => {
    act()
    const now = await until(
      t,
      (current) =>
        (want.path === undefined || current.path === want.path) &&
        (want.running === undefined || current.running === want.running)
    )
    const server = want.server === undefined ? undefined : await serverRunning(t, want.server)
    const ok =
      (want.path === undefined || now.path === want.path) &&
      (want.running === undefined || now.running === want.running) &&
      (want.server === undefined || server === want.server)
    t.check(`navigation: ${name}`, ok, { want, now, server })
    return now
  }

  // The bugs this run is for, in the order they were found.
  await step("the header's name goes home", () => click(t, ".header-brand"), { path: "/", running: false })
  await step("S on the home page starts, on Today", () => press(t, "s"), {
    path: "/today",
    running: true,
    server: true,
  })
  const started = seen(t)
  t.check("navigation: S on the home page puts the caret in the description", started.focus === "What are you working on?", started)
  blur(t)
  await step("Back shows it running on the home page", () => back(t), { path: "/", running: true })
  await step("S on the home page stops it", () => press(t, "s"), { path: "/", running: false, server: false })
  await step("S again starts a new one, on Today", () => press(t, "s"), {
    path: "/today",
    running: true,
    server: true,
  })
  blur(t)
  await step("Back again", () => back(t), { path: "/", running: true })
  await step("the home page's Stop stops it", () => click(t, ".home-timer-stop"), {
    running: false,
    server: false,
  })
  await step("the home page's Today link shows it stopped", () => click(t, '.home-pages a[href="/today"]'), {
    path: "/today",
    running: false,
  })
  await step("the header's name goes home again", () => click(t, ".header-brand"), { path: "/", running: false })
  await step("play starts it, on Today", () => click(t, ".home-play"), { path: "/today", running: true, server: true })

  // Coming back to the app mustn't pull the caret into the description, or S would type into it.
  blur(t)
  await step("Back to the home page", () => back(t), { path: "/", running: true })
  await step("the home page's History link keeps it running", () => click(t, '.home-pages a[href="/history"]'), {
    path: "/history",
    running: true,
  })
  const onHistory = seen(t)
  t.check("navigation: History, shown again, doesn't take the caret", onHistory.focus !== "What are you working on?", onHistory)
  await step("S on History stops it", () => press(t, "s"), { path: "/history", running: false, server: false })
  await step("S on History starts one", () => press(t, "s"), { path: "/history", running: true, server: true })
  blur(t)
  await step("the tab bar's Today keeps it running", () => click(t, '.page-tabs a[href="/today"]'), {
    path: "/today",
    running: true,
  })
  await step("S on Today stops it", () => press(t, "s"), { path: "/today", running: false, server: false })
  await step("the home page shows it stopped", () => click(t, ".header-brand"), { path: "/", running: false })
}
