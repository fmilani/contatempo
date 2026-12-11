import { expect, test } from "bun:test"
import { createAppTools, registerAppTools } from "@/lib/agent-tools"
import type { Entry, Label } from "@/lib/api"
import { createFakeApi } from "./fake-api"

const work: Label = { id: "work", name: "Client A", color: "#2563eb" }
const admin: Label = { id: "admin", name: "Admin", color: "#16a34a" }
const entry = (id: string, labelIds: string[], start: string, end: string | null, description = id): Entry => ({
  id,
  description,
  labelIds,
  startedAt: start,
  endedAt: end,
})

const entries = [
  entry("a", ["work"], "2026-11-10T09:00:00Z", "2026-11-10T10:30:00Z", "API review #<label:work>"),
  entry("b", ["admin"], "2026-11-10T14:00:00Z", "2026-11-10T14:30:00Z"),
  entry("c", ["work", "admin"], "2026-11-12T09:00:00Z", "2026-11-12T10:00:00Z"),
  entry("d", [], "2026-11-12T11:00:00Z", "2026-11-12T11:15:00Z"),
  // Outside the days asked for.
  entry("e", ["work"], "2026-11-20T09:00:00Z", "2026-11-20T10:00:00Z"),
]

function tools(running: Entry | null = null, now = Date.parse("2026-11-12T12:00:00Z")) {
  const fake = createFakeApi({ labels: [work, admin], entries })
  const list = createAppTools({
    api: fake.api,
    running: () => running,
    labels: () => [admin, work],
    timeZone: () => "UTC",
    now: () => now,
  })
  return Object.fromEntries(list.map((tool) => [tool.name, tool]))
}

test("the running timer: what it's for, by label name, and for how long", async () => {
  const running = entry("r", ["work"], "2026-11-12T11:20:00Z", null, "Deep work #<label:work>")
  expect(await tools(running).get_running_timer.execute({})).toEqual({
    running: true,
    description: "Deep work #Client A",
    labels: ["Client A"],
    startedAt: "2026-11-12T11:20:00Z",
    elapsedMinutes: 40,
  })
  expect(await tools(null).get_running_timer.execute({})).toEqual({ running: false })
})

test("a summary totals the days asked for, by label and by day", async () => {
  const summary = (await tools().get_time_summary.execute({ from: "2026-11-10", to: "2026-11-12" })) as {
    entries: number
    totalMinutes: number
    byLabel: { label: string; hours: number; minutes: number }[]
    byDay: { day: string; minutes: number }[]
  }
  expect(summary.entries).toBe(4)
  // 90 + 30 + 60 + 15.
  expect(summary.totalMinutes).toBe(195)
  // An entry with two labels counts toward each.
  expect(summary.byLabel).toEqual([
    { label: "Client A", hours: 2.5, minutes: 150 },
    { label: "Admin", hours: 1.5, minutes: 90 },
    { label: "No label", hours: 0.25, minutes: 15 },
  ])
  expect(summary.byDay.map((day) => [day.day, day.minutes])).toEqual([
    ["2026-11-10", 120],
    ["2026-11-12", 75],
  ])
})

test("a summary can keep to some labels, by name in any case, and counts the running timer to now", async () => {
  const running = entry("r", ["work"], "2026-11-12T11:30:00Z", null)
  const summary = (await tools(running).get_time_summary.execute({
    from: "2026-11-12",
    to: "2026-11-12",
    labels: ["client a"],
  })) as { entries: number; totalMinutes: number; labelsFilter: string[] }
  // Entry c's hour, and the 30 minutes running.
  expect(summary.entries).toBe(2)
  expect(summary.totalMinutes).toBe(90)
  expect(summary.labelsFilter).toEqual(["client a"])
})

test("a summary says what's wrong with what it was asked", async () => {
  const { get_time_summary } = tools()
  expect(await get_time_summary.execute({ from: "2026-11-31", to: "2026-12-01" })).toMatchObject({
    error: expect.stringContaining("YYYY-MM-DD"),
  })
  expect(await get_time_summary.execute({ from: "2026-11-12", to: "2026-11-10" })).toMatchObject({
    error: expect.stringContaining("before"),
  })
  expect(await get_time_summary.execute({ from: "2024-01-01", to: "2026-11-10" })).toMatchObject({
    error: expect.stringContaining("400 days"),
  })
  expect(await get_time_summary.execute({ from: "2026-11-10", to: "2026-11-12", labels: ["Nope"] })).toEqual({
    error: "No label named Nope.",
    labels: ["Admin", "Client A"],
  })
})

test("the tools register with the browser's agent as read-only, and unregister", () => {
  const registered: { name: string; annotations?: Record<string, boolean>; signal?: AbortSignal }[] = []
  const doc = document as Document & { modelContext?: unknown }
  doc.modelContext = {
    registerTool: async (tool: { name: string; annotations?: Record<string, boolean> }, options?: { signal?: AbortSignal }) => {
      registered.push({ name: tool.name, annotations: tool.annotations, signal: options?.signal })
    },
  }
  try {
    const fake = createFakeApi({ labels: [], entries: [] })
    const unregister = registerAppTools({ api: fake.api, running: () => null, labels: () => [], timeZone: () => "UTC" })
    expect(registered.map((tool) => tool.name)).toEqual(["get_running_timer", "get_time_summary", "start_timer", "stop_timer"])
    // Only the two that read are read-only; all four carry the user's text.
    expect(registered.map((tool) => tool.annotations?.readOnlyHint)).toEqual([true, true, false, false])
    expect(registered.every((tool) => tool.annotations?.untrustedContentHint)).toBe(true)
    unregister()
    expect(registered.every((tool) => tool.signal?.aborted)).toBe(true)
  } finally {
    delete doc.modelContext
  }
})

test("without WebMCP, registering does nothing", () => {
  const fake = createFakeApi({ labels: [], entries: [] })
  const unregister = registerAppTools({ api: fake.api, running: () => null, labels: () => [], timeZone: () => "UTC" })
  expect(() => unregister()).not.toThrow()
})

// A store for the write tools, like the app's, without a page.
async function storeTools(seed: { labels?: Label[]; entries?: Entry[] } = {}) {
  const { createTrackerStore } = await import("@/lib/tracker-store")
  const fake = createFakeApi({ labels: seed.labels ?? [work], entries: seed.entries ?? [] })
  const store = createTrackerStore(fake.api)
  store.seed({ labels: seed.labels ?? [work], running: seed.entries?.find((entry) => entry.endedAt === null) ?? null })
  const list = createAppTools({
    api: fake.api,
    running: () => store.get().running,
    labels: () => store.get().labels,
    timeZone: () => "UTC",
    known: () => store.get().known,
    start: (details) => store.start(undefined, details),
    stop: () => store.stop(),
    createLabel: (name) => store.createLabel(name),
  })
  return { fake, store, tools: Object.fromEntries(list.map((tool) => [tool.name, tool])) }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

test("start_timer starts one already described, reusing labels by name and making new ones", async () => {
  const { fake, store, tools } = await storeTools()

  const result = await tools.start_timer.execute({ description: "  Add the   tools ", labels: ["client a", "WebMCP"] })
  expect(result).toMatchObject({ started: true, description: "Add the tools", labels: ["Client A", "WebMCP"], newLabels: ["WebMCP"] })

  // Shown at once, before the server answers, and saved with its labels in the text.
  const running = store.get().running!
  const webmcp = store.get().labels.find((label) => label.name === "WebMCP")!
  expect(running.description).toBe(`Add the tools #<label:work> #<label:${webmcp.id}>`)
  expect(running.labelIds).toEqual(["work", webmcp.id])
  await settle()
  expect(fake.entries().find((entry) => entry.endedAt === null)).toMatchObject({
    description: `Add the tools #<label:work> #<label:${webmcp.id}>`,
    labelIds: ["work", webmcp.id],
  })
  expect(fake.labels().map((label) => label.name).sort()).toEqual(["Client A", "WebMCP"])
})

test("start_timer won't stop a running timer by surprise", async () => {
  const running = entry("r", ["work"], new Date(Date.now() - 60_000).toISOString(), null, "Theirs")
  const { fake, tools } = await storeTools({ entries: [running] })

  expect(await tools.start_timer.execute({ description: "Mine" })).toMatchObject({
    error: expect.stringContaining("already running"),
    running: { description: "Theirs" },
  })
  await settle()
  expect(fake.entries()).toEqual([running])
})

test("stop_timer stops it and says what stopped; with none running it says so", async () => {
  const running = entry("r", ["work"], new Date(Date.now() - 5 * 60_000).toISOString(), null, "Deep work #<label:work>")
  const { fake, store, tools } = await storeTools({ entries: [running] })

  expect(await tools.stop_timer.execute({})).toMatchObject({
    stopped: true,
    description: "Deep work #Client A",
    labels: ["Client A"],
    minutes: 5,
  })
  expect(store.get().running).toBeNull()
  await settle()
  expect(fake.entries()[0].endedAt).not.toBeNull()

  expect(await tools.stop_timer.execute({})).toEqual({ stopped: false, reason: "No timer is running." })
})

test("start_timer refuses labels too long to save, and waits until the app knows what runs", async () => {
  const { tools } = await storeTools()
  expect(await tools.start_timer.execute({ description: "x", labels: ["a".repeat(51)] })).toMatchObject({
    error: expect.stringContaining("50 characters"),
  })

  const fake = createFakeApi({ labels: [], entries: [] })
  const loading = createAppTools({
    api: fake.api,
    running: () => null,
    labels: () => [],
    timeZone: () => "UTC",
    known: () => false,
    start: () => "never",
    stop: () => {},
    createLabel: () => work,
  })
  expect(await loading.find((tool) => tool.name === "start_timer")!.execute({ description: "x" })).toMatchObject({
    error: expect.stringContaining("loading"),
  })
})
