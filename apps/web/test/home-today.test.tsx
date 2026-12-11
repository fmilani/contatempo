import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, mock, test } from "bun:test"
import type { Entry, Label } from "@/lib/api"
import { createFakeApi } from "./fake-api"

// The home page reads from this browser when signed out; the fake stands in for it.
let fake = createFakeApi()
mock.module("@/lib/local-api", () => ({ createLocalApi: () => fake.api }))

const { HomeToday } = await import("@/components/home-today")

const work: Label = { id: "work", name: "Work", color: "#2563eb" }
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

afterEach(() => {
  fake = createFakeApi()
})

test("idle: the play button, today's total, and the two pages", async () => {
  const morning = new Date()
  morning.setHours(0, 5, 0, 0)
  const done: Entry = {
    id: "a",
    description: "Earlier",
    labelIds: [],
    startedAt: morning.toISOString(),
    endedAt: new Date(morning.getTime() + 30 * 60_000).toISOString(),
  }
  fake = createFakeApi({ labels: [], entries: [done] })
  render(<HomeToday />)

  expect(screen.getByRole("link", { name: "Start tracking" })).toBeTruthy()
  await waitFor(() => expect(screen.getByText("30m")).toBeTruthy())
  expect(screen.getByText(/today/).textContent).toBe("30m today")
  const pages = within(screen.getByRole("navigation", { name: "Pages" }))
  expect(pages.getByRole("link", { name: "Today" }).getAttribute("href")).toBe("/today")
  expect(pages.getByRole("link", { name: "History" }).getAttribute("href")).toBe("/history")
})

test("running: the timer takes the play button's place, and Stop stops it", async () => {
  const running: Entry = {
    id: "r",
    description: "Deep work #<label:work>",
    labelIds: ["work"],
    startedAt: minutesAgo(Math.min(12, new Date().getHours() * 60 + new Date().getMinutes())),
    endedAt: null,
  }
  fake = createFakeApi({ labels: [work], entries: [running] })
  const user = userEvent.setup()
  render(<HomeToday />)

  const timer = within(await screen.findByRole("region", { name: "Timer" }))
  expect(timer.getByRole("timer", { name: "Elapsed time" })).toBeTruthy()
  expect(timer.getByText("Deep work")).toBeTruthy()
  expect(timer.getByText("Work")).toBeTruthy()
  expect(timer.getByRole("link", { name: "Open" }).getAttribute("href")).toBe("/today")
  expect(screen.queryByRole("link", { name: "Start tracking" })).toBeNull()

  await user.click(timer.getByRole("button", { name: "Stop" }))
  expect(await screen.findByRole("link", { name: "Start tracking" })).toBeTruthy()
  await waitFor(() => expect(fake.entries()[0].endedAt).not.toBeNull())
})
