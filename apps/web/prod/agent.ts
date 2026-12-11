// Checks contatempo in production, signed in, as the prod test account, through a headless Chrome
// that keeps its own profile (so it stays signed in) and has WebMCP on. Run with Bun:
//
//   bun prod/agent.ts signin   signs the test account in, with a link from its mailbox
//   bun prod/agent.ts seed     clears the test account and fills it with known entries
//   bun prod/agent.ts smoke    seeds, then checks prod's pages and tools; exits 1 on a failure
//
// It needs agent-browser on PATH, and the test account's mailbox in
// ~/.local/share/contatempo-agent/test-mailbox: its address on the first line, its password on
// the second. Nothing here touches any other account: every read and write is the test account's
// own session, through the app's API or its pages.

import { mkdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const APP = process.env.CONTATEMPO_URL ?? "https://contatempo.app"
const SUPABASE = "https://einpoqtcbddpknokrmqk.supabase.co"
const AGENT_DIR = join(homedir(), ".local/share/contatempo-agent")
const PROFILE = join(AGENT_DIR, "test")
const SESSION = "ct-test"
const ZONE = "America/Sao_Paulo"

// --- The browser ----------------------------------------------------------------------------

function browser(...args: string[]): string {
  const run = Bun.spawnSync(["agent-browser", "--session", SESSION, "--profile", PROFILE, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  })
  return run.stdout.toString() + run.stderr.toString()
}

// The JSON a command printed, past agent-browser's notes around it.
function json<T>(output: string): T {
  const start = output.search(/[[{]/)
  const end = Math.max(output.lastIndexOf("}"), output.lastIndexOf("]"))
  if (start === -1 || end < start) throw new Error(`No JSON in: ${output.slice(0, 300)}`)
  // A note can follow the value; parse the longest prefix that's whole.
  for (let at = end; at > start; at = Math.max(output.lastIndexOf("}", at - 1), output.lastIndexOf("]", at - 1))) {
    try {
      return JSON.parse(output.slice(start, at + 1)) as T
    } catch {
      // Not whole yet: try an earlier end.
    }
  }
  throw new Error(`Couldn't read JSON from: ${output.slice(0, 300)}`)
}

// What a script in the page returned. agent-browser prints it as JSON, over several lines for an
// array or object, after any notes about the page: the value is the longest tail that parses. A
// value it couldn't print, like undefined, comes back as null.
function evaluate<T>(script: string): T {
  const lines = browser("eval", script).trim().split("\n")
  for (let from = lines.length - 1; from >= 0; from--) {
    try {
      return JSON.parse(lines.slice(from).join("\n")) as T
    } catch {
      // Not whole yet: take one more line.
    }
  }
  return null as T
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function open(path: string) {
  browser("open", APP + path)
  // The page's tools register once it has hydrated.
  for (let i = 0; i < 30; i++) {
    if (browser("webmcp", "list").includes("start_timer")) return
    await sleep(500)
  }
  throw new Error(`${path} didn't register its WebMCP tools`)
}

function tool<T = Record<string, unknown>>(name: string, input: unknown = {}): T {
  return json<T>(browser("webmcp", "invoke", name, "--params", JSON.stringify(input)))
}

// --- The test account's session and data ----------------------------------------------------

function accessToken(): string | null {
  return evaluate<string | null>(`(() => {
    const parts = document.cookie.split("; ").filter((c) => /^sb-[a-z]+-auth-token(\\.\\d+)?=/.test(c)).sort()
    if (!parts.length) return null
    const raw = parts.map((c) => decodeURIComponent(c.slice(c.indexOf("=") + 1))).join("").replace(/^base64-/, "")
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/")
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))).access_token
  })()`)
}

type Rest = <T>(method: string, path: string, body?: unknown) => Promise<T>

async function rest(): Promise<{ call: Rest; userId: string; email: string }> {
  const token = accessToken()
  if (!token) throw new Error("The test account isn't signed in: run `bun prod/agent.ts signin`.")
  const key = process.env.SUPABASE_ANON_KEY ?? readAnonKey()
  // return=representation: a write answers with the rows it wrote, like the labels' ids.
  const headers = {
    apikey: key,
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  }
  const call: Rest = async (method, path, body) => {
    const response = await fetch(SUPABASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
    const text = await response.text()
    return (text ? JSON.parse(text) : null) as never
  }
  const user = await call<{ id: string; email: string }>("GET", "/auth/v1/user")
  if (!user.email?.startsWith("contatempo-test-")) {
    throw new Error(`Signed in as ${user.email}, not the test account: refusing to touch it.`)
  }
  return { call, userId: user.id, email: user.email }
}

// The public key, as the app's pages carry it in their JS.
function readAnonKey(): string {
  const found = evaluate<string | null>(`(async () => {
    for (const src of [...document.scripts].map((s) => s.src).filter(Boolean)) {
      const text = await fetch(src).then((r) => r.text()).catch(() => "")
      const match = text.match(/sb_publishable_[A-Za-z0-9_-]+|eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\\.eyJpc3MiOiJzdXBhYmFzZSI[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+/)
      if (match) return match[0]
    }
    return null
  })()`)
  if (!found) throw new Error("Couldn't find the app's public key in its pages.")
  return found
}

// --- signin ---------------------------------------------------------------------------------

async function signin() {
  mkdirSync(PROFILE, { recursive: true })
  const [address, password] = readFileSync(join(AGENT_DIR, "test-mailbox"), "utf8").trim().split("\n")
  await open("/today")
  if (accessToken()) {
    console.log("Already signed in.")
    return
  }
  const mail = async (path: string, init?: RequestInit) =>
    (await fetch(`https://api.mail.tm${path}`, init)).json() as Promise<Record<string, unknown>>
  const { token } = (await mail("/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address, password }),
  })) as { token: string }
  const auth = { headers: { Authorization: `Bearer ${token}` } }
  const asked = new Date().toISOString().slice(0, 19)

  browser("open", `${APP}/login`)
  await sleep(2500)
  browser("fill", "input[type=email]", address)
  evaluate(`(() => { document.querySelector("form").requestSubmit(); return 1 })()`)

  let link: string | null = null
  for (let i = 0; i < 30 && !link; i++) {
    await sleep(3000)
    const list = (await mail("/messages", auth)) as { "hydra:member": { id: string; createdAt: string }[] }
    const fresh = list["hydra:member"].find((message) => message.createdAt.slice(0, 19) >= asked)
    if (!fresh) continue
    const message = (await mail(`/messages/${fresh.id}`, auth)) as { html?: string[] }
    const href = (message.html ?? []).join("").match(/href="([^"]+verify[^"]+)"/)?.[1]
    link = href ? href.replace(/&amp;/g, "&") : null
  }
  if (!link) throw new Error("No sign-in email arrived.")
  browser("open", link)
  await sleep(5000)
  if (!accessToken()) throw new Error("The sign-in link didn't sign the test account in.")
  console.log(`Signed in as ${address}.`)
}

// --- seed -----------------------------------------------------------------------------------

// The known data: four labels, and three weeks of weekday entries, the same every run, ending
// on the last working day before today. Today has none, so Today starts empty.
const LABELS = [
  { name: "Client A", color: "#2563eb" },
  { name: "Admin", color: "#d97706" },
  { name: "Learning", color: "#16a34a" },
  { name: "Meetings", color: "#7c3aed" },
] as const

const PLAN: { label: (typeof LABELS)[number]["name"] | null; description: string; start: string; minutes: number }[] = [
  { label: "Meetings", description: "Standup", start: "09:00", minutes: 30 },
  { label: "Client A", description: "API review", start: "09:45", minutes: 120 },
  { label: "Admin", description: "Inbox", start: "13:00", minutes: 45 },
  { label: "Learning", description: "Course", start: "14:00", minutes: 60 },
  { label: null, description: "", start: "15:30", minutes: 30 },
]

// The instant a wall time on a day is, in the account's zone.
function instant(day: string, clock: string): string {
  const [hours, minutes] = clock.split(":").map(Number)
  const guess = Date.parse(`${day}T00:00:00Z`) + (hours * 60 + minutes) * 60_000
  const shown = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hourCycle: "h23", hour: "2-digit", minute: "2-digit" })
    .format(guess)
    .split(":")
    .map(Number)
  const drift = (shown[0] * 60 + shown[1] - (hours * 60 + minutes)) * 60_000
  return new Date(guess - drift).toISOString()
}

function workdays(count: number): string[] {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date())
  const days: string[] = []
  for (let back = 1; days.length < count && back < 60; back++) {
    const date = new Date(Date.parse(`${today}T12:00:00Z`) - back * 86_400_000)
    const weekday = date.getUTCDay()
    if (weekday !== 0 && weekday !== 6) days.push(date.toISOString().slice(0, 10))
  }
  return days.reverse()
}

export const SEED_DAYS = 15
export const SEED_MINUTES_PER_DAY = PLAN.reduce((sum, item) => sum + item.minutes, 0)

async function seed() {
  await open("/today")
  const { call, userId, email } = await rest()
  await call("DELETE", `/rest/v1/time_entries?user_id=eq.${userId}`)
  await call("DELETE", `/rest/v1/labels?user_id=eq.${userId}`)

  const labels = await call<{ id: string; name: string }[]>("POST", "/rest/v1/labels?select=id,name", LABELS)
  const byName = new Map(labels.map((label) => [label.name, label.id]))

  let count = 0
  for (const day of workdays(SEED_DAYS)) {
    for (const item of PLAN) {
      const started = instant(day, item.start)
      const ended = new Date(Date.parse(started) + item.minutes * 60_000).toISOString()
      const labelId = item.label ? byName.get(item.label)! : null
      await call("POST", "/rest/v1/rpc/save_entry", {
        p_id: crypto.randomUUID(),
        p_create: true,
        p_description: labelId ? `${item.description} #<label:${labelId}>`.trim() : item.description,
        p_started_at: started,
        p_ended_at: ended,
        p_label_ids: labelId ? [labelId] : [],
      })
      count++
    }
  }
  console.log(`Seeded ${email}: ${labels.length} labels, ${count} entries over ${SEED_DAYS} workdays.`)
}

// --- smoke ----------------------------------------------------------------------------------

type Check = { name: string; ok: boolean; detail?: string }

async function smoke() {
  await seed()
  const checks: Check[] = []
  const check = (name: string, ok: boolean, detail?: unknown) => {
    checks.push({ name, ok, detail: ok ? undefined : JSON.stringify(detail)?.slice(0, 300) })
  }
  // Whether a timer runs, as the database has it, through the test account's session: on any
  // page, the home page included, which has no WebMCP tools of its own.
  const serverRunning = async () => {
    const { call } = await rest()
    return (await call<unknown[]>("GET", "/rest/v1/time_entries?select=id&ended_at=is.null")).length > 0
  }
  const tools = { open, tool, evaluate, browser, check, sleep, serverRunning }
  const pages = await import("./smoke-pages")
  await pages.run(tools)
  // Then page to page, in one page load, as a person moves through the app.
  const navigation = await import("./smoke-navigation")
  await navigation.run(tools)

  // Leave the account as seeded, with nothing running. Through the account, not a page's tool: the
  // run can end on the home page, which has none.
  const { call } = await rest()
  await call("POST", "/rest/v1/rpc/stop_timer", {})
  const failed = checks.filter((each) => !each.ok)
  for (const each of checks) console.log(`${each.ok ? "✓" : "✗"} ${each.name}${each.detail ? `  ${each.detail}` : ""}`)
  console.log(failed.length ? `\n${failed.length} of ${checks.length} checks failed.` : `\nAll ${checks.length} checks passed.`)
  if (failed.length) process.exit(1)
}

const command = process.argv[2]
const commands: Record<string, () => Promise<void>> = { signin, seed, smoke }
if (!commands[command]) {
  console.error("Usage: bun prod/agent.ts signin | seed | smoke")
  process.exit(2)
}
await commands[command]()
