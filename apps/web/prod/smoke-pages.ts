// The checks `bun prod/agent.ts smoke` runs, on the seeded test account. Each drives prod as a
// person or an assistant would, through the pages and their WebMCP tools, and records what it saw.

type Tools = {
  open: (path: string) => Promise<void>
  tool: <T = Record<string, unknown>>(name: string, input?: unknown) => T
  evaluate: <T>(script: string) => T
  browser: (...args: string[]) => string
  check: (name: string, ok: boolean, detail?: unknown) => void
  sleep: (ms: number) => Promise<void>
}

type Act = { ok: boolean; error?: { message: string } }

const title = (t: Tools) => t.evaluate<string>("document.title")
const text = (t: Tools, selector: string) =>
  t.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`)

// Presses what's at a point with the mouse, as a person does: what's under the pointer gets it,
// so something drawn over the control, or letting clicks through, is caught.
function pointerPress(t: Tools, selector: string, text: string) {
  const at = t.evaluate<[number, number] | null>(`(() => {
    const target = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find((el) => el.checkVisibility() && el.textContent.trim() === ${JSON.stringify(text)})
    if (!target) return null
    const box = target.getBoundingClientRect()
    return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)]
  })()`)
  if (!at) return false
  t.browser("mouse", "move", String(at[0]), String(at[1]))
  t.browser("mouse", "down")
  t.browser("mouse", "up")
  return true
}

// The account menu's theme, on a page: open the menu, press Dark, then System, with the mouse.
async function themeToggles(t: Tools, path: string) {
  // Opened as a link would: the home page has no page tools, which t.open waits for.
  t.evaluate(`(() => { location.assign(${JSON.stringify(path)}); return 1 })()`)
  await t.sleep(3500)
  const scheme = () => t.evaluate<string | null>(`document.documentElement.getAttribute("data-color-scheme")`)
  t.evaluate(`(() => { document.querySelector(".account-trigger")?.click(); return 1 })()`)
  await t.sleep(600)
  const dark = pointerPress(t, "[role=radio]", "Dark")
  await t.sleep(400)
  const darkened = scheme()
  pointerPress(t, "[role=radio]", "System")
  await t.sleep(400)
  t.check(`the account menu's theme changes on ${path}`, dark && darkened === "dark" && scheme() === "system", { darkened, now: scheme() })
  t.browser("press", "Escape")
}

export async function run(t: Tools) {
  // The theme, from the account menu, on the home page, whose header lets clicks through, and in the app.
  await themeToggles(t, "/")
  await themeToggles(t, "/today")

  // Today: signed in, empty, the timer idle.
  await t.open("/today")
  t.check("Today's title", title(t) === "Today · contatempo", title(t))
  t.check("signed in as the test account", t.evaluate<string>(
    `document.querySelector(".account-trigger")?.getAttribute("aria-label") ?? ""`
  ).startsWith("Account: contatempo-test-"))
  t.check("Today starts empty", text(t, ".history-total") === "0s", text(t, ".history-total"))
  t.check("nothing running", t.tool<{ running: boolean }>("get_running_timer").running === false)

  // The page tools see the controls.
  const snapshot = t.tool<{ label?: string; component: string }[]>("snapshot")
  const labels = snapshot.map((entry) => entry.label)
  for (const name of ["Start timer", "Add entry", "Today", "History"]) {
    t.check(`snapshot has ${name}`, labels.includes(name), labels)
  }
  // Signed in, the account button is named for the account.
  t.check("snapshot has the account", labels.some((label) => label?.startsWith("Account: ")), labels)
  t.check("every control in the snapshot has a name", snapshot.every((entry) => entry.label), snapshot)

  // start_timer: described and labelled, shown at once in the header and the tab.
  const started = t.tool<{ started?: boolean; labels?: string[] }>("start_timer", {
    description: "Smoke test",
    labels: ["client a"],
  })
  t.check("start_timer starts, reusing a label by name", started.started === true && started.labels?.[0] === "Client A", started)
  await t.sleep(1500)
  t.check("the header shows it", (text(t, ".header-timer") ?? "").includes("Smoke test"), text(t, ".header-timer"))
  // The tab's title ticks once a second, so the first tick can land a moment after the header.
  const tab = /^● 0:00:\d\d Smoke test #Client A · Today · contatempo$/
  for (let i = 0; i < 6 && !tab.test(title(t)); i++) await t.sleep(500)
  t.check("the tab shows it", tab.test(title(t)), title(t))
  t.check("start_timer refuses while one runs", "error" in t.tool("start_timer", { description: "Again" }))

  // Going to History keeps the timer, with no Start in between.
  t.evaluate(`(() => {
    window.__seen = []
    const note = () => {
      const state = document.querySelector(".header-timer") ? "running" : document.querySelector(".header-start") ? "start" : "blank"
      if (window.__seen.at(-1) !== state) window.__seen.push(state)
    }
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true })
    note()
    return 1
  })()`)
  t.browser("find", "role", "link", "click", "--name", "History")
  await t.sleep(2500)
  const seen = t.evaluate<string[]>("window.__seen ?? []")
  t.check("History keeps the timer running in the header", !seen.includes("start"), seen)
  t.check("History's title has the timer", title(t).endsWith("· History · contatempo") && title(t).startsWith("● "), title(t))

  // History: this week by default, then the controls an assistant drives.
  t.check("History opens on a week", /^[A-Z][a-z]{2} \d/.test(text(t, ".period-title") ?? ""), text(t, ".period-title"))
  const month = t.tool<Act>("act", {
    steps: [
      { ref: "Period", action: "setValue", args: ["Month"] },
      { ref: "Previous period", action: "press" },
    ],
  })
  t.check("Month, then the month before", month.ok && /^[A-Z][a-z]+ \d{4}$/.test(text(t, ".period-title") ?? ""), [month, text(t, ".period-title")])
  const filtered = t.tool<Act>("act", { steps: [{ ref: "Only Client A", action: "setPressed", args: [true] }] })
  await t.sleep(800)
  t.check("a label filters History", filtered.ok && t.evaluate<string>("location.search").includes("label="), filtered)
  const shown = t.tool<Act>("act", { steps: [{ ref: "Show all", action: "press" }] })
  t.check("Show all clears it", shown.ok && !t.evaluate<string>("location.search").includes("label="), shown)
  t.tool<Act>("act", { steps: [{ ref: "Period", action: "setValue", args: ["Week"] }] })

  // get_time_summary: the seeded days, by label.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date())
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - 40 * 86_400_000).toISOString().slice(0, 10)
  const summary = t.tool<{ entries?: number; byLabel?: { label: string; minutes: number }[] }>("get_time_summary", {
    from,
    to: today,
  })
  const client = summary.byLabel?.find((row) => row.label === "Client A")?.minutes ?? 0
  // 15 seeded workdays of 2h for Client A, plus the running smoke timer.
  t.check("get_time_summary counts the seeded weeks", summary.entries === 76 && client >= 1800 && client < 1805, summary)

  // stop_timer: the entry lands on Today.
  const stopped = t.tool<{ stopped?: boolean }>("stop_timer")
  t.check("stop_timer stops it", stopped.stopped === true, stopped)
  await t.sleep(1000)
  t.check("the tab goes back to the page's title", title(t) === "History · contatempo", title(t))
  await t.open("/today")
  t.check("Today lists the stopped entry", (text(t, ".entry-row") ?? "").includes("Smoke test"), text(t, ".entry-row"))

  // Deleting needs a person: refused, then allowed, through the dialog.
  const asked = t.browser(
    "webmcp", "invoke", "act", "--detach", "--params",
    JSON.stringify({ steps: [{ ref: "Delete Smoke test", action: "press" }] })
  ).match(/[A-F0-9]{32}/)?.[0]
  await t.sleep(1500)
  t.check("delete asks the person first", (text(t, "[role=alertdialog] h2") ?? "") === "Let the assistant do this?", text(t, "[role=alertdialog] h2"))
  t.browser("find", "role", "button", "click", "--name", "Don't allow")
  await t.sleep(1000)
  const refused = asked ? t.browser("webmcp", "result", asked) : ""
  t.check("Don't allow keeps the entry", refused.includes("The person said no") && (text(t, ".entry-row") ?? "").includes("Smoke test"), refused.slice(0, 200))

  const again = t.browser(
    "webmcp", "invoke", "act", "--detach", "--params",
    JSON.stringify({ steps: [{ ref: "Delete Smoke test", action: "press" }] })
  ).match(/[A-F0-9]{32}/)?.[0]
  await t.sleep(1500)
  // A real click: the dialog's buttons only count a pointer press as the person's.
  t.evaluate(`(() => {
    const button = [...document.querySelectorAll("[data-slot=alert-dialog-close]")].find((b) => b.textContent === "Allow")
    const box = button.getBoundingClientRect()
    window.__allow = [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)]
    return 1
  })()`)
  const [x, y] = t.evaluate<[number, number]>("window.__allow")
  t.browser("mouse", "move", String(x), String(y))
  t.browser("mouse", "down")
  t.browser("mouse", "up")
  await t.sleep(1500)
  const allowed = again ? t.browser("webmcp", "result", again) : ""
  t.check("Allow deletes it", allowed.includes('"ok": true') && text(t, ".entry-row") === null, allowed.slice(0, 200))
}
