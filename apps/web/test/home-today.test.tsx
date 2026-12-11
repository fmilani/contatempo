import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, mock, test } from "bun:test"
import type { Entry, Label } from "@/lib/api"
import { createFakeApi } from "./fake-api"

// The home page reads from this browser when signed out; the fake stands in for it.
let fake = createFakeApi()
mock.module("@/lib/local-api", () => ({ createLocalApi: () => fake.api }))
// Where S goes when it starts a timer: to Today, like the play button.
const pushed: string[] = []
mock.module("next/navigation", () => ({ useRouter: () => ({ push: (href: string) => pushed.push(href) }) }))

const { HomeToday } = await import("@/components/home-today")
const { ApiProvider } = await import("@/components/api-context")
const { TrackerProvider } = await import("@/components/timer-slot")

// The home page inside the app's data, as the root layout gives it: the records and the one store.
function Home() {
  return (
    <ApiProvider api={fake.api}>
      <TrackerProvider api={fake.api}>
        <HomeToday />
      </TrackerProvider>
    </ApiProvider>
  )
}

const work: Label = { id: "work", name: "Work", color: "#2563eb" }
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

afterEach(() => {
  fake = createFakeApi()
  pushed.length = 0
  sessionStorage.clear()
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
  render(<Home />)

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
  render(<Home />)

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

test("before anything was ever tracked, it says how to start instead of a zero total", async () => {
  render(<Home />)
  expect(await screen.findByText("Press play to start tracking.")).toBeTruthy()
  expect(screen.queryByText(/today$/)).toBeNull()
})

test("with entries from before but none today, it shows today's zero", async () => {
  const lastWeek: Entry = {
    id: "old",
    description: "Old",
    labelIds: [],
    startedAt: minutesAgo(7 * 24 * 60),
    endedAt: minutesAgo(7 * 24 * 60 - 30),
  }
  fake = createFakeApi({ labels: [], entries: [lastWeek] })
  render(<Home />)
  await waitFor(() => expect(screen.getByText(/today/).textContent).toBe("0s today"))
  expect(screen.queryByText("Press play to start tracking.")).toBeNull()
})

test("S starts a timer from the home page, going to Today as the play button does", async () => {
  const user = userEvent.setup()
  render(<Home />)
  await screen.findByText("Press play to start tracking.")
  expect(screen.getByText(/or press/).textContent).toBe("or press S to start")
  expect(screen.getByRole("link", { name: "Start tracking" }).getAttribute("aria-keyshortcuts")).toBe("S")

  await user.keyboard("s")
  expect(pushed).toEqual(["/today"])
  // The ask Today takes, to start from the moment S was pressed.
  expect(sessionStorage.getItem("contatempo:start")).not.toBeNull()
})

test("S stops a running timer on the home page", async () => {
  const running: Entry = {
    id: "r",
    description: "Deep work",
    labelIds: [],
    startedAt: minutesAgo(Math.min(5, new Date().getHours() * 60 + new Date().getMinutes())),
    endedAt: null,
  }
  fake = createFakeApi({ labels: [], entries: [running] })
  const user = userEvent.setup()
  render(<Home />)
  await screen.findByRole("region", { name: "Timer" })
  expect(screen.getByText(/or press/).textContent).toBe("or press S to stop")

  await user.keyboard("s")
  expect(await screen.findByRole("link", { name: "Start tracking" })).toBeTruthy()
  await waitFor(() => expect(fake.entries()[0].endedAt).not.toBeNull())
  expect(pushed).toEqual([])
})

test("S stops a running timer, and S again starts a new one, going to Today", async () => {
  const running: Entry = {
    id: "r",
    description: "Deep work",
    labelIds: [],
    startedAt: minutesAgo(Math.min(5, new Date().getHours() * 60 + new Date().getMinutes())),
    endedAt: null,
  }
  fake = createFakeApi({ labels: [], entries: [running] })
  const user = userEvent.setup()
  render(<Home />)
  await screen.findByRole("region", { name: "Timer" })

  // Stop, then at once start: the second S sees the stop, though the page hasn't re-read yet.
  await user.keyboard("s")
  await user.keyboard("s")
  expect(pushed).toEqual(["/today"])
  expect(sessionStorage.getItem("contatempo:start")).not.toBeNull()
  await waitFor(() => expect(fake.entries()[0].endedAt).not.toBeNull())
})
