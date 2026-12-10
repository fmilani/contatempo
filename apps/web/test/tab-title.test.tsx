import { act, render } from "@testing-library/react"
import { expect, test } from "bun:test"
import { stripTimer, TabTitle, timerTitle } from "@/components/tab-title"
import { TrackerProvider, useTrackerStore } from "@/components/timer-slot"
import type { Entry, Label } from "@/lib/api"
import { createFakeApi } from "./fake-api"

const work: Label = { id: "work", name: "Work", color: "#2563eb" }
const running: Entry = {
  id: "r",
  description: "Deep work #<label:work>",
  labelIds: ["work"],
  startedAt: "2026-11-22T09:00:00Z",
  endedAt: null,
}

test("the title starts with the running time and what it's for, labels by name", () => {
  const byId = new Map([[work.id, work]])
  expect(timerTitle(running, byId, Date.parse("2026-11-22T09:42:13Z"))).toBe("● 0:42:13 Deep work #Work")
  expect(timerTitle({ ...running, description: "" }, byId, Date.parse("2026-11-22T10:00:00Z"))).toBe("● 1:00:00")
  expect(timerTitle(null, byId, 0)).toBeNull()
})

test("the page's own title is what follows the timer", () => {
  expect(stripTimer("● 0:42:13 Deep work · History · contatempo")).toBe("History · contatempo")
  expect(stripTimer("History · contatempo")).toBe("History · contatempo")
})

test("the tab shows the timer while it runs, and goes back to the page's title when it stops", async () => {
  document.title = "History · contatempo"
  const fake = createFakeApi({ labels: [work], entries: [{ ...running, startedAt: new Date(Date.now() - 5 * 60_000).toISOString() }] })
  let store: ReturnType<typeof useTrackerStore> | null = null
  function Grab() {
    store = useTrackerStore()
    return null
  }
  render(
    <TrackerProvider api={fake.api}>
      <Grab />
      <TabTitle />
    </TrackerProvider>
  )
  act(() => store!.seed({ labels: [work], running: fake.entries()[0] }))
  expect(document.title).toMatch(/^● 0:05:0\d Deep work #Work · History · contatempo$/)

  act(() => store!.stop())
  expect(document.title).toBe("History · contatempo")
})
