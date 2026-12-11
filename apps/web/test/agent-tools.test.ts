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
    expect(registered.map((tool) => tool.name)).toEqual(["get_running_timer", "get_time_summary"])
    expect(registered.every((tool) => tool.annotations?.readOnlyHint && tool.annotations?.untrustedContentHint)).toBe(true)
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
