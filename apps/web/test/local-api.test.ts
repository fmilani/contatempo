import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { beforeEach, expect, test } from "bun:test"
import type { Entry, Label } from "@/lib/api"
import { createLocalApi } from "@/lib/local-api"

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

const work: Label = { id: "work", name: "Work", color: "#2563eb" }
const at = (hour: number, minute = 0) => new Date(Date.UTC(2026, 11, 6, hour, minute)).toISOString()
const entry = (id: string, start: number, end: number | null, labelIds: string[] = []): Entry => ({
  id,
  description: id,
  labelIds,
  startedAt: at(start),
  endedAt: end === null ? null : at(end),
})

test("a timer started in the browser runs, stops, and is listed once finished, newest first", async () => {
  const api = createLocalApi()
  await api.startTimer("a", at(9))
  expect((await api.getRunning())?.id).toBe("a")
  expect(await api.listEntries({ labelIds: [] })).toEqual([])

  // Starting another ends the first where the second begins: one timer runs at a time.
  await api.startTimer("b", at(10))
  expect((await api.getRunning())?.id).toBe("b")
  await api.stopTimer(at(11))
  expect(await api.getRunning()).toBeNull()
  expect((await api.listEntries({ labelIds: [] })).map((e) => [e.id, e.endedAt])).toEqual([
    ["b", at(11)],
    ["a", at(10)],
  ])
})

test("it keeps what's stored across reloads, as a new page would open it", async () => {
  await createLocalApi().saveEntry(entry("a", 9, 10), true)
  expect((await createLocalApi().listEntries({ labelIds: [] })).map((e) => e.id)).toEqual(["a"])
})

test("lists filter by days, labels and a limit, like the server", async () => {
  const api = createLocalApi()
  await api.createLabel(work)
  await api.saveEntry(entry("early", 8, 9), true)
  await api.saveEntry(entry("labelled", 10, 11, ["work"]), true)
  await api.saveEntry(entry("late", 12, 13), true)

  expect((await api.listEntries({ from: at(9, 30), to: at(12), labelIds: [] })).map((e) => e.id)).toEqual(["labelled"])
  expect((await api.listEntries({ labelIds: ["work"] })).map((e) => e.id)).toEqual(["labelled"])
  expect((await api.listEntries({ labelIds: [], limit: 2 })).map((e) => e.id)).toEqual(["late", "labelled"])
})

test("it refuses what the server would, and a refused change leaves nothing behind", async () => {
  const api = createLocalApi()
  await api.createLabel(work)
  await expect(api.createLabel({ ...work, id: "other" })).rejects.toThrow(/already a label named Work/)
  await expect(api.saveEntry(entry("a", 9, 10, ["gone"]), true)).rejects.toThrow(/label no longer exists/)
  await expect(api.saveEntry(entry("a", 10, 9), true)).rejects.toThrow(/end before it starts/)
  await expect(api.saveEntry(entry("missing", 9, 10), false)).rejects.toThrow(/no longer exists/)
  expect(await api.listEntries({ labelIds: [] })).toEqual([])

  await api.saveEntry(entry("a", 9, 10), true)
  await expect(api.saveEntry(entry("a", 9, 10), true)).rejects.toThrow(/already exists/)
})

test("details, edits and deletes change only that entry", async () => {
  const api = createLocalApi()
  await api.createLabel(work)
  await api.saveEntry(entry("a", 9, 10), true)
  await api.saveEntry(entry("b", 11, 12), true)

  await api.setEntryDetails("a", "Planning #<label:work>", ["work"])
  await api.saveEntry({ ...entry("b", 11, 13) }, false)
  await api.deleteEntry("missing")
  const [b, a] = await api.listEntries({ labelIds: [] })
  expect(a).toMatchObject({ id: "a", description: "Planning #<label:work>", labelIds: ["work"] })
  expect(b.endedAt).toBe(at(13))

  await api.deleteEntry("a")
  expect((await api.listEntries({ labelIds: [] })).map((e) => e.id)).toEqual(["b"])
})

test("everything can be read out, and cleared once it lives elsewhere", async () => {
  const api = createLocalApi()
  await api.createLabel(work)
  await api.saveEntry(entry("a", 9, 10, ["work"]), true)
  expect(await api.exportAll()).toEqual({ labels: [work], entries: [entry("a", 9, 10, ["work"])] })
  await api.clear()
  expect(await api.exportAll()).toEqual({ labels: [], entries: [] })
})

// Deleting a label keeps its entries and their time; where it was, they say #name as plain text.
// Making it again, by name, joins them back: the text becomes the label, and the entry gets it.
test("a deleted label leaves #name in its entries, and making it again joins them back", async () => {
  const api = createLocalApi()
  const fix: Label = { id: "fix", name: "fix", color: "#db2777" }
  await api.createLabel(work)
  await api.createLabel(fix)
  await api.saveEntry({ ...entry("a", 9, 10, ["work", "fix"]), description: "Bug #<label:work> #<label:fix>" }, true)
  await api.saveEntry({ ...entry("b", 11, 12), description: "Says #fixed, not the label" }, true)

  await api.deleteLabel("fix")
  expect((await api.listLabels()).map((label) => label.name)).toEqual(["Work"])
  const [, a] = await api.listEntries({ labelIds: [] })
  expect(a).toMatchObject({ description: "Bug #<label:work> #fix", labelIds: ["work"], endedAt: at(10) })

  // Made again under the same name, in another case even: a's #fix joins it; b's #fixed doesn't.
  await api.createLabel({ id: "fix2", name: "Fix", color: "#db2777" })
  const [b, again] = await api.listEntries({ labelIds: [] })
  expect(again).toMatchObject({ description: "Bug #<label:work> #<label:fix2>", labelIds: ["work", "fix2"] })
  expect(b.description).toBe("Says #fixed, not the label")
})

test("renaming or recoloring a label keeps its entries, and a new name joins the text that says it", async () => {
  const api = createLocalApi()
  await api.createLabel(work)
  await api.saveEntry({ ...entry("a", 9, 10, ["work"]), description: "#<label:work>" }, true)
  await api.saveEntry({ ...entry("b", 11, 12), description: "Left as #client text" }, true)

  await api.updateLabel({ ...work, color: "#16a34a" })
  expect(await api.listLabels()).toEqual([{ ...work, color: "#16a34a" }])
  await api.updateLabel({ id: "work", name: "Client", color: "#16a34a" })
  const [b, a] = await api.listEntries({ labelIds: ["work"] })
  expect(a.description).toBe("#<label:work>")
  expect(b).toMatchObject({ description: "Left as #<label:work> text", labelIds: ["work"] })

  // A name another label has is refused.
  await api.createLabel({ id: "x", name: "Admin", color: "#2563eb" })
  await expect(api.updateLabel({ id: "x", name: "client", color: "#2563eb" })).rejects.toThrow("already a label")
})
