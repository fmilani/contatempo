import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { beforeEach, expect, test } from "bun:test"
import type { Entry, Label } from "@/lib/api"
import { createLocalApi } from "@/lib/local-api"
import { moveToAccount } from "@/lib/sync"
import { createFakeApi } from "./fake-api"

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

const at = (hour: number) => new Date(Date.UTC(2026, 11, 6, hour)).toISOString()
const entry = (id: string, start: number, end: number | null, labelIds: string[] = [], description = id): Entry => ({
  id,
  description,
  labelIds,
  startedAt: at(start),
  endedAt: end === null ? null : at(end),
})

test("signing in moves the browser's entries and labels into the account, then forgets them here", async () => {
  const local = createLocalApi()
  const mine: Label = { id: "local-work", name: "work", color: "#16a34a" }
  const reading: Label = { id: "reading", name: "Reading", color: "#7c3aed" }
  await local.createLabel(mine)
  await local.createLabel(reading)
  await local.saveEntry(entry("a", 9, 10, ["local-work"], "Plan #<label:local-work>"), true)
  await local.saveEntry(entry("b", 11, 12, ["reading"], "Book #<label:reading>"), true)

  const theirs: Label = { id: "account-work", name: "Work", color: "#2563eb" }
  const account = createFakeApi({ labels: [theirs], entries: [entry("old", 7, 8)] })

  expect(await moveToAccount(local, account.api)).toBe(2)

  // A label the account has by name is used instead of a copy; a new one comes along as it is.
  expect(account.labels().map((label) => label.id).sort()).toEqual(["account-work", "reading"])
  const moved = Object.fromEntries(account.entries().map((e) => [e.id, e]))
  expect(moved.a).toMatchObject({ description: "Plan #<label:account-work>", labelIds: ["account-work"] })
  expect(moved.b).toMatchObject({ description: "Book #<label:reading>", labelIds: ["reading"] })
  expect(moved.old).toBeTruthy()
  expect(await local.exportAll()).toEqual({ labels: [], entries: [] })
})

test("a timer running in both places: the one started later keeps running", async () => {
  const local = createLocalApi()
  await local.startTimer("here", at(10))
  const account = createFakeApi({ entries: [entry("there", 9, null)] })

  await moveToAccount(local, account.api)

  const byId = Object.fromEntries(account.entries().map((e) => [e.id, e]))
  expect(byId.there.endedAt).toBe(at(10))
  expect(byId.here.endedAt).toBeNull()
})

test("a timer started earlier here ends where the account's began", async () => {
  const local = createLocalApi()
  await local.startTimer("here", at(8))
  const account = createFakeApi({ entries: [entry("there", 9, null)] })

  await moveToAccount(local, account.api)

  const byId = Object.fromEntries(account.entries().map((e) => [e.id, e]))
  expect(byId.here.endedAt).toBe(at(9))
  expect(byId.there.endedAt).toBeNull()
})

test("a move that fails halfway keeps the rest here, and finishes on the next try", async () => {
  const local = createLocalApi()
  for (const id of ["a", "b", "c", "d", "e", "f"]) await local.saveEntry(entry(id, 9, 10), true)
  const account = createFakeApi()
  // The sixth entry fails, after the first five have moved.
  let saves = 0
  const flaky = {
    ...account.api,
    saveEntry: async (moved: Entry, create: boolean) => {
      if (++saves === 6) throw new Error("Couldn't reach the server")
      return account.api.saveEntry(moved, create)
    },
  }

  await expect(moveToAccount(local, flaky)).rejects.toThrow()
  expect((await local.exportAll()).entries.map((e) => e.id)).toEqual(["f"])

  expect(await moveToAccount(local, account.api)).toBe(1)
  expect(account.entries().map((e) => e.id).sort()).toEqual(["a", "b", "c", "d", "e", "f"])
  expect(await local.exportAll()).toEqual({ labels: [], entries: [] })
})

test("with nothing tracked here, nothing moves", async () => {
  const account = createFakeApi({ entries: [entry("old", 7, 8)] })
  expect(await moveToAccount(createLocalApi(), account.api)).toBe(0)
  expect(account.entries()).toHaveLength(1)
})
