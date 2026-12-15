import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { OverlayHost } from "@ui-sdk/react/overlays"
import { Activity, useState, type ReactNode } from "react"
import { HeaderTimer } from "@/components/header-timer"
import { TrackerProvider } from "@/components/timer-slot"
import { expect, setSystemTime, test, vi } from "bun:test"
import { HistoryView, TodayView, type EmailReport } from "@/components/tracker"
import { emptyHistoryQuery, type HistoryQuery } from "@/lib/history-query"
import type { Entry, Label } from "@/lib/api"
import { createFakeApi } from "./fake-api"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

const work: Label = { id: "work", name: "Work", color: "#2563eb" }
const admin: Label = { id: "admin", name: "Admin", color: "#16a34a" }

const at = (day: number, hour: number, minute = 0, second = 0) =>
  new Date(2026, 10, day, hour, minute, second).toISOString()

const entries: Entry[] = [
  { id: "e1", description: "Write report", labelIds: ["work"], startedAt: at(10, 9), endedAt: at(10, 10, 30) },
  { id: "e2", description: "Invoices", labelIds: ["admin"], startedAt: at(10, 14, 0, 20), endedAt: at(10, 14, 30, 20) },
  { id: "e3", description: "Planning", labelIds: ["work", "admin"], startedAt: at(12, 9), endedAt: at(12, 10) },
  { id: "e4", description: "", labelIds: [], startedAt: at(12, 11), endedAt: at(12, 11, 15) },
]

// The page with the app's header, which holds the timer, as the shell lays them out.
function WithHeader({ children }: { children: ReactNode }) {
  return (
    <TrackerProvider>
      <header>
        <HeaderTimer />
      </header>
      {children}
    </TrackerProvider>
  )
}

// The same entries on today, early in the morning, for the Today page, which lists today only:
// Write report 1:00–2:30, Invoices 2:40–3:10, Planning 3:20–4:20, and an untitled one 4:30–4:45.
const todayAt = (hour: number, minute = 0) => {
  const date = new Date()
  date.setHours(hour, minute, 0, 0)
  return date.toISOString()
}
const todays: Entry[] = [
  { ...entries[0], startedAt: todayAt(1), endedAt: todayAt(2, 30) },
  { ...entries[1], startedAt: todayAt(2, 40), endedAt: todayAt(3, 10) },
  { ...entries[2], startedAt: todayAt(3, 20), endedAt: todayAt(4, 20) },
  { ...entries[3], startedAt: todayAt(4, 30), endedAt: todayAt(4, 45) },
]

// Bun's fake timers take Vitest's options, shouldAdvanceTime and toFake, which its types leave out.
const useFakeTimers = (options: { shouldAdvanceTime?: boolean; toFake?: string[] }) =>
  (vi.useFakeTimers as (options: object) => void)(options)

// The Today page, with the header and its timer: today's total and entries.
async function setup(
  seed = { labels: [work, admin], entries: todays },
  takeStartRequest?: () => string | null
) {
  const fake = createFakeApi(seed)
  const user = userEvent.setup()
  render(
    <>
      <WithHeader>
        <TodayView api={fake.api} takeStartRequest={takeStartRequest} />
      </WithHeader>
      <OverlayHost />
    </>
  )
  await screen.findByRole("heading", { name: "Today" })
  await waitFor(() => expect(screen.queryByText("Loading entries…")).toBeNull())
  return { ...fake, user }
}

// The week the entries above are in, Monday to Sunday.
const fixtureWeek: HistoryQuery = { range: ["2026-11-09", "2026-11-15"], labelIds: [] }

// The history page, with its filters held in state like the URL would hold them. It opens on the
// entries' week; pass emptyHistoryQuery for the page's own default, this week.
async function setupHistory(
  seed = { labels: [work, admin], entries },
  initial: HistoryQuery = fixtureWeek,
  onEmailReport?: EmailReport
) {
  const fake = createFakeApi(seed)
  const user = userEvent.setup()
  const queries: HistoryQuery[] = []
  function Page() {
    const [query, setQuery] = useState(initial)
    return (
      <HistoryView
        api={fake.api}
        query={query}
        onQueryChange={(next) => {
          queries.push(next)
          setQuery(next)
        }}
        onEmailReport={onEmailReport}
      />
    )
  }
  render(
    <>
      <WithHeader>
        <Page />
      </WithHeader>
      <OverlayHost />
    </>
  )
  await screen.findByRole("region", { name: "Summary" })
  return { ...fake, user, queries }
}

const today = () => within(screen.getByRole("region", { name: "Today" }))
// The list of days, where the entries are; the running one is also in the header.
const dayList = () => within(screen.getByRole("list", { name: "Entries by day" }))

// Deletes an entry from the trash button at the end of its row.
async function deleteRow(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole("button", { name: new RegExp(`^Delete ${name} at`) }))
}

// Types into a description editor, then picks the label menu's option named `option`.
async function pickLabel(user: ReturnType<typeof userEvent.setup>, typed: string, option: string | RegExp) {
  await user.keyboard(typed)
  await user.click(await screen.findByRole("option", { name: option }))
}

const timerDescription = () => screen.getByRole("textbox", { name: "What are you working on?" })
const optionNames = () => screen.queryAllByRole("option").map((option) => option.textContent)
// The label menu lists its options a moment after a key: waits until they're `names`.
const expectOptions = (names: string[]) => waitFor(() => expect(optionNames()).toEqual(names))

const summary = () => within(screen.getByRole("region", { name: "Summary" }))
// How many entries the list shows, the running one included.
const listed = () => document.querySelectorAll(".entry-row").length
// The time by label, as each line reads: name, time, share and change.
const byLabelRows = () =>
  within(summary().getByRole("list", { name: "Time by label" }))
    .getAllByRole("listitem")
    .map((item) => item.textContent)
// The label line's button, which shows only that label's entries.
const labelButton = (name: string) => summary().getByRole("button", { name: new RegExp(`^Only ${name}:`) })
const total = () => summary().getByText((_, element) => element?.classList.contains("history-total") ?? false).textContent

test("shows the total, the time by label and daily subtotals", async () => {
  const { user } = await setupHistory()

  expect(total()).toBe("3h 15m")
  expect(listed()).toBe(4)
  // Labels by time, then the time without one, each with its share of the total. Nothing was
  // tracked the week before, so there's no change to show.
  await waitFor(() => expect(summary().getByText("Nothing tracked last week")).toBeTruthy())
  expect(byLabelRows()).toEqual(["Work2h 30m77%", "Admin1h 30m46%", "No label15m8%"])
  void user

  const days = within(screen.getByRole("list", { name: "Entries by day" })).getAllByRole("listitem", { name: /2026/ })
  expect(days).toHaveLength(2)
  expect(within(days[0]).getByText("1h 15m")).toBeTruthy()
  expect(within(days[1]).getByText("2h 00m")).toBeTruthy()
  expect(within(days[0]).getByText("No description")).toBeTruthy()
})

test("idle, the header has the name and Start; running, the timer takes its place", async () => {
  const { user, entries } = await setup({ labels: [work], entries: [] })

  const header = within(screen.getByRole("banner"))
  expect(header.getByRole("link", { name: "contatempo" })).toBeTruthy()
  expect(header.getByRole("button", { name: "Start timer" })).toBeTruthy()
  expect(screen.queryByRole("region", { name: "Timer" })).toBeNull()
  expect(screen.queryByRole("timer")).toBeNull()

  await user.click(screen.getByRole("button", { name: "Start timer" }))

  const timer = within(await header.findByRole("region", { name: "Timer" }))
  expect(timer.getByRole("timer", { name: "Elapsed time" })).toBeTruthy()
  expect(timer.getByRole("button", { name: "Stop timer" })).toBeTruthy()
  expect(header.queryByRole("link", { name: "contatempo" })).toBeNull()
  expect(entries()).toMatchObject([{ description: "", labelIds: [], endedAt: null }])
  // On a computer the description is typed right in the header.
  expect(timer.getByRole("textbox", { name: "What are you working on?" })).toBeTruthy()
  // Labels are typed into the description: there's no labels button.
  expect(screen.queryByRole("button", { name: /labels/i })).toBeNull()
  // The new timer is the first entry in Recent.
  expect(today().queryByText("Nothing tracked yet. Press Start to begin.")).toBeNull()
  expect(today().getByText("No description").closest("[data-running]")).not.toBeNull()
})

test("the description saves while the timer runs, and Stop saves what was just typed", async () => {
  const { user, entries } = await setup({ labels: [work], entries: [] })
  await user.click(screen.getByRole("button", { name: "Start timer" }))
  const description = await screen.findByRole("textbox", { name: "What are you working on?" })

  await user.type(description, "Deep work")
  await waitFor(() => expect(entries()[0].description).toBe("Deep work"))
  expect(entries()[0].endedAt).toBeNull()

  // No pause and no blur, as with a keyboard shortcut or an agent: Stop must save what was typed first.
  await user.type(description, " and review")
  const stop = screen.getByRole("button", { name: "Stop timer" })
  act(() => stop.click())

  expect(await screen.findByRole("button", { name: "Start timer" })).toBeTruthy()
  expect(entries()[0]).toMatchObject({ description: "Deep work and review" })
  expect(entries()[0].endedAt).not.toBeNull()
  expect(today().getByText("Deep work and review")).toBeTruthy()
  // The header is back to the name and Start.
  expect(screen.queryByRole("timer")).toBeNull()
})

test("the running timer has no edit button on a computer, and its description takes focus on start", async () => {
  const { user } = await setup({ labels: [], entries: [] })

  await user.click(screen.getByRole("button", { name: "Start timer" }))

  const card = within(await screen.findByRole("region", { name: "Timer" }))
  expect(card.queryByRole("button", { name: /edit/i })).toBeNull()
  const description = card.getByRole("textbox", { name: "What are you working on?" })
  await waitFor(() => expect(document.activeElement).toBe(description))
})

test("starting with S focuses the description without typing the S into it", async () => {
  const { user, entries: stored } = await setup({ labels: [], entries: [] })

  await user.keyboard("s")
  const description = screen.getByRole("textbox", { name: "What are you working on?" })
  await waitFor(() => expect(document.activeElement).toBe(description))
  expect(description).toHaveProperty("textContent", "")

  await user.keyboard("Review")
  expect(description).toHaveProperty("textContent", "Review")
  await waitFor(() => expect(stored()[0]).toMatchObject({ description: "Review", endedAt: null }))
})

test("a timer already running when the page opens doesn't take focus", async () => {
  const runningEntry: Entry = {
    id: "r1",
    description: "From before",
    labelIds: [],
    startedAt: new Date(Date.now() - 60_000).toISOString(),
    endedAt: null,
  }
  await setup({ labels: [], entries: [runningEntry] })

  const description = await screen.findByRole("textbox", { name: "What are you working on?" })
  expect(description).toHaveProperty("textContent", "From before")
  expect(document.activeElement).not.toBe(description)
})

test("a label's line shows only its entries, and more lines add theirs", async () => {
  const { user } = await setupHistory()

  await user.click(labelButton("Admin"))
  expect(labelButton("Admin").getAttribute("aria-pressed")).toBe("true")
  await waitFor(() => expect(listed()).toBe(2))
  expect(total()).toBe("1h 30m")
  expect(screen.getByText("Invoices")).toBeTruthy()
  expect(screen.getByText("Planning")).toBeTruthy()
  expect(screen.queryByText("Write report")).toBeNull()
  // Every label is still listed, with its time in the whole period, so another can be added.
  expect(byLabelRows()).toEqual(["Work2h 30m77%", "Admin1h 30m46%", "No label15m8%"])

  await user.click(labelButton("Work"))
  await waitFor(() => expect(listed()).toBe(3))
  expect(screen.queryByText("No description")).toBeNull()

  await user.click(screen.getByRole("button", { name: "Show all" }))
  await waitFor(() => expect(listed()).toBe(4))
})

test("Week, Month and Year show the period holding the one in view, and the arrows step through them", async () => {
  const { user, queries } = await setupHistory()

  expect(screen.getByRole("heading", { name: "Nov 9 – 15" })).toBeTruthy()
  expect(screen.getByRole("radio", { name: "Week" }).getAttribute("aria-checked")).toBe("true")

  await user.click(screen.getByRole("button", { name: "Previous period" }))
  expect(queries.at(-1)?.range).toEqual(["2026-11-02", "2026-11-08"])
  await waitFor(() => expect(listed()).toBe(0))
  expect(screen.getByText("Nothing tracked this week.")).toBeTruthy()

  await user.click(screen.getByRole("button", { name: "Next period" }))
  await waitFor(() => expect(listed()).toBe(4))

  await user.click(screen.getByRole("radio", { name: "Month" }))
  expect(queries.at(-1)?.range).toEqual(["2026-11-01", "2026-11-30"])
  expect(screen.getByRole("heading", { name: "November 2026" })).toBeTruthy()
  await user.click(screen.getByRole("radio", { name: "Year" }))
  expect(queries.at(-1)?.range).toEqual(["2026-01-01", "2026-12-31"])
})

// Stepping to a period: until its entries and its comparison are both known, the page keeps the
// last period it showed, dimmed and out of reach, never the new title over the old numbers. A
// period seen before shows again at once, without waiting for a read.
test("a period picked shows once it and its comparison are known; one seen before, at once", async () => {
  const earlier = { id: "e9", description: "Week before", labelIds: ["work"], startedAt: at(3, 9), endedAt: at(3, 10) }
  const { user, api, holdReads } = await setupHistory({ labels: [work, admin], entries: [...entries, earlier] })
  const listEntries = vi.spyOn(api, "listEntries")
  const period = () => document.querySelector(".history-period")!
  // Let the read-ahead settle, so only the step's own reads are left.
  await new Promise((resolve) => setTimeout(resolve, 50))

  // A week back: it and its comparison were read ahead, so it shows at once, reads held or not.
  const release = holdReads()
  await user.click(screen.getByRole("button", { name: "Previous period" }))
  expect(period().hasAttribute("data-busy")).toBe(false)
  expect(dayList().getByText("Week before")).toBeTruthy()
  // Another: its comparison wasn't read yet, so the week before stays, whole, dimmed and inert.
  await user.click(screen.getByRole("button", { name: "Previous period" }))
  expect(screen.getByRole("heading", { name: "Oct 26 – Nov 1" })).toBeTruthy()
  expect(period().hasAttribute("data-busy")).toBe(true)
  expect(period().hasAttribute("inert")).toBe(true)
  expect(dayList().getByText("Week before")).toBeTruthy()
  expect(total()).toBe("1h 00m")
  release()
  await waitFor(() => expect(period().hasAttribute("data-busy")).toBe(false))
  expect(total()).toBe("0s")
  expect(screen.getByText("Nothing tracked this week.")).toBeTruthy()

  // Back to weeks seen before: shown at once, with reads held, so nothing waits on them.
  const reads = listEntries.mock.calls.length
  const releaseAgain = holdReads()
  await user.click(screen.getByRole("button", { name: "Next period" }))
  expect(period().hasAttribute("data-busy")).toBe(false)
  expect(dayList().getByText("Week before")).toBeTruthy()
  expect(summary().getByText("Nothing tracked last week")).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Next period" }))
  expect(period().hasAttribute("data-busy")).toBe(false)
  expect(total()).toBe("3h 15m")
  expect(summary().getByText(/▲ 2h 15m more than last week/)).toBeTruthy()
  releaseAgain()
  // Only the periods newly read ahead, none of the ones shown.
  for (const call of listEntries.mock.calls.slice(reads)) {
    expect([at(2, 0), at(9, 0)]).not.toContain(call[0].from)
  }
})

// A change made while another period is on screen reaches the periods kept too, so going back to
// one shows it, rather than what was read before the change.
test("a change made in one period shows in the others kept, when they're shown again", async () => {
  const { user } = await setupHistory()
  await user.click(screen.getByRole("button", { name: "Previous period" }))
  await waitFor(() => expect(screen.getByText("Nothing tracked this week.")).toBeTruthy())
  await user.click(screen.getByRole("button", { name: "Next period" }))
  await waitFor(() => expect(listed()).toBe(4))

  await deleteRow(user, "Invoices")
  await user.click(screen.getByRole("button", { name: "Previous period" }))
  await waitFor(() => expect(screen.getByText("Nothing tracked this week.")).toBeTruthy())
  // Its comparison, the week that changed, has the change.
  await user.click(screen.getByRole("button", { name: "Next period" }))
  expect(listed()).toBe(3)
  expect(dayList().queryByText("Invoices")).toBeNull()
})

test("without dates in its URL, the page shows this week, and can't step past it", async () => {
  await setupHistory(undefined, emptyHistoryQuery)

  expect(screen.getByRole("radio", { name: "Week" }).getAttribute("aria-checked")).toBe("true")
  expect(screen.getByRole("button", { name: "Next period" }).hasAttribute("disabled")).toBe(true)
  expect(screen.getByText("Nothing tracked this week.")).toBeTruthy()
})

test("a bar per day shows its time, and pressing one opens that day in the list", async () => {
  const { user } = await setupHistory()

  const chart = summary().getByRole("list", { name: "Time by day" })
  const bars = within(chart).getAllByRole("listitem")
  expect(bars).toHaveLength(7)
  expect(within(chart).getByRole("button", { name: "Tuesday, November 10: 2h 00m; Work 1h 30m, Admin 30m" })).toBeTruthy()
  expect(within(chart).getByRole("img", { name: "Wednesday, November 11: nothing tracked" })).toBeTruthy()

  await user.click(dayToggle(/November 10, 2026/))
  expect(dayToggle(/November 10, 2026/).getAttribute("aria-expanded")).toBe("false")
  await user.click(within(chart).getByRole("button", { name: "Tuesday, November 10: 2h 00m; Work 1h 30m, Admin 30m" }))
  await waitFor(() => expect(dayToggle(/November 10, 2026/).getAttribute("aria-expanded")).toBe("true"))
  // It lights up once it's there, to catch the eye, and only it.
  const day = dayToggle(/November 10, 2026/).closest("[data-day]") as HTMLElement
  await waitFor(() => expect(day.hasAttribute("data-highlight")).toBe(true), { timeout: 2000 })
  expect(document.querySelectorAll("[data-highlight]")).toHaveLength(1)
})

// A month is charted by its weeks, from Monday, cut to the month; pressing one shows that week,
// the whole of it, as pressing a month in a year shows that month.
test("a month has a bar a week, and pressing one shows that week", async () => {
  const { user, queries } = await setupHistory()
  await user.click(screen.getByRole("radio", { name: "Month" }))
  const chart = await waitFor(() => summary().getByRole("list", { name: "Time by week" }))
  expect(within(chart).getAllByRole("listitem")).toHaveLength(6)
  // Nov 1 is a Sunday: the first week is that one day.
  expect(within(chart).getByRole("img", { name: "November 1: nothing tracked" })).toBeTruthy()

  await user.click(within(chart).getByRole("button", { name: /^November 9 – 15: 3h 15m;/ }))
  expect(queries.at(-1)?.range).toEqual(["2026-11-09", "2026-11-15"])
  expect(await screen.findByRole("heading", { name: "Nov 9 – 15" })).toBeTruthy()
})

test("the total and each label are compared with the period before", async () => {
  const lastWeek = (entry: Entry, minutes: number): Entry => ({
    ...entry,
    id: `${entry.id}-before`,
    startedAt: new Date(Date.parse(entry.startedAt) - 7 * 86_400_000).toISOString(),
    endedAt: new Date(Date.parse(entry.startedAt) - 7 * 86_400_000 + minutes * 60_000).toISOString(),
  })
  await setupHistory({
    labels: [work, admin],
    entries: [...entries, lastWeek(entries[0], 60), lastWeek(entries[1], 120)],
  })

  // 3h 15m now against 3h before.
  await waitFor(() => expect(summary().getByText("▲ 15m more than last week")).toBeTruthy())
  expect(byLabelRows()).toEqual(["Work2h 30m77%+1h 30m", "Admin1h 30m46%−30m", "No label15m8%+15m"])
})

test("says when no entry in the period has the labels picked", async () => {
  await setupHistory(
    { labels: [work, admin], entries: [entries[0]] },
    { ...fixtureWeek, labelIds: ["admin"] }
  )

  expect(await screen.findByText("No entries with these labels in this period.")).toBeTruthy()
})

test("adds a past entry by hand, one hour long by default", async () => {
  const { user, entries: stored } = await setupHistory({ labels: [work], entries: [] }, emptyHistoryQuery)

  await user.click(screen.getByRole("button", { name: "Add entry" }))
  const dialog = within(await screen.findByRole("dialog", { name: "Add entry" }))
  await user.type(dialog.getByRole("textbox", { name: "Entry description" }), "Workshop")
  await user.click(dialog.getByRole("button", { name: "Save entry" }))

  expect(await screen.findByText("Workshop")).toBeTruthy()
  const [saved] = stored()
  expect(Date.parse(saved.endedAt!) - Date.parse(saved.startedAt)).toBe(3_600_000)
  expect(listed()).toBe(1)
})

test("an agent can find every control, start and stop a timer, and needs a person to delete", async () => {
  const { entries: stored } = await setup()

  // Toasts are hidden from agents in the app (the shell marks them data-agent-hidden), and one
  // left by an earlier test file can linger in the shared toaster here.
  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "toast")
  for (const entry of components) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  }
  const labels = components.map((entry) => entry.label)
  for (const label of ["Start timer", "Add entry"]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label)
  }
  expect(labels.some((label) => label?.startsWith("Change description of Invoices at"))).toBe(true)

  const started = await agent.act({ steps: [{ ref: "Start timer", action: "press" }] })
  expect(started.ok, started.error?.message).toBe(true)
  await screen.findByRole("timer")
  const running = agent.snapshot().filter((entry) => !entry.offPage).map((entry) => entry.label)
  for (const label of ["Stop timer", "What are you working on?"]) {
    expect(running, `${label} is missing once the timer runs`).toContain(label)
  }

  const described = await agent.act({
    steps: [{ ref: "What are you working on?", action: "setValue", args: ["Agent task #<label:work>"] }],
  })
  expect(described.ok, described.error?.message).toBe(true)
  await waitFor(() =>
    expect(stored().find((entry) => entry.endedAt === null)).toMatchObject({
      description: "Agent task #<label:work>",
      labelIds: ["work"],
    })
  )

  const stopped = await agent.act({ steps: [{ ref: "Stop timer", action: "press" }] })
  expect(stopped.ok, stopped.error?.message).toBe(true)
  await screen.findByRole("button", { name: "Start timer" })
  expect(stored().every((entry) => entry.endedAt !== null)).toBe(true)

  const remove = { steps: [{ ref: "Delete Planning", action: "press" }] }
  expect((await agent.act(remove)).ok).toBe(false)
  expect(stored().some((entry) => entry.id === "e3")).toBe(true)

  approve = true
  const removed = await agent.act(remove)
  expect(removed.ok, removed.error?.message).toBe(true)
  await waitFor(() => expect(stored().some((entry) => entry.id === "e3")).toBe(false))
})

// The home page's play button opens the timer page asking it to start, from the moment it was pressed.
test("opened from the play button, the timer page starts a timer from the press", async () => {
  const pressed = new Date(Date.now() - 2000).toISOString()
  const take = vi.fn(() => pressed)
  const { entries: stored } = await setup(undefined, take)

  await screen.findByRole("timer", { name: "Elapsed time" })
  expect(take).toHaveBeenCalledTimes(1)
  await waitFor(() =>
    expect(stored().find((entry) => entry.endedAt === null)?.startedAt).toBe(pressed)
  )
  // The description takes focus, as when Start is pressed.
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "What are you working on?" }))
  )
})

// Next keeps a page you left mounted and hidden, and shows it again on the way back: the home
// page's S or play button then opens a Today that was already there.
test("Today shown again, as Next does on the way back, still starts the timer it's asked for", async () => {
  const fake = createFakeApi({ labels: [], entries: [] })
  let ask: string | null = null
  const take = () => {
    const at = ask
    ask = null
    return at
  }
  function App() {
    const [shown, setShown] = useState(true)
    return (
      <WithHeader>
        <button type="button" onClick={() => setShown((now) => !now)}>
          Toggle Today
        </button>
        <Activity mode={shown ? "visible" : "hidden"}>
          <TodayView api={fake.api} takeStartRequest={take} />
        </Activity>
      </WithHeader>
    )
  }
  const user = userEvent.setup()
  render(<App />)
  await screen.findByRole("button", { name: "Start timer" })

  // Away to the home page, which asks for a timer, and back.
  await user.click(screen.getByRole("button", { name: "Toggle Today" }))
  ask = new Date().toISOString()
  await user.click(screen.getByRole("button", { name: "Toggle Today" }))

  expect(await screen.findByRole("button", { name: "Stop timer" })).toBeTruthy()
  await waitFor(() => expect(fake.entries().some((entry) => entry.endedAt === null)).toBe(true))
  expect(ask).toBeNull()
})

test("the description takes the caret once when a timer starts, not again when the app is shown again", async () => {
  const fake = createFakeApi({ labels: [], entries: [] })
  function App() {
    const [shown, setShown] = useState(true)
    return (
      <>
        <button type="button" onClick={() => setShown((now) => !now)}>
          Toggle app
        </button>
        <Activity mode={shown ? "visible" : "hidden"}>
          <WithHeader>
            <TodayView api={fake.api} />
          </WithHeader>
        </Activity>
      </>
    )
  }
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole("button", { name: "Start timer" }))
  const description = await screen.findByRole("textbox", { name: "What are you working on?" })
  await waitFor(() => expect(document.activeElement).toBe(description))

  // Away to the home page and back: the caret stays where it was put, so S still stops.
  await user.click(screen.getByRole("button", { name: "Toggle app" }))
  await user.click(screen.getByRole("button", { name: "Toggle app" }))
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(document.activeElement).not.toBe(screen.getByRole("textbox", { name: "What are you working on?" }))
})

test("opened from the play button with a timer already running, it keeps that one", async () => {
  const take = vi.fn(() => new Date().toISOString())
  const running: Entry = { id: "r", description: "Already going", labelIds: [], startedAt: at(12, 12), endedAt: null }
  const { entries: stored } = await setup({ labels: [work], entries: [running] }, take)

  await screen.findByRole("timer", { name: "Elapsed time" })
  await waitFor(() => expect(take).toHaveBeenCalledTimes(1))
  expect(stored().filter((entry) => entry.endedAt === null)).toEqual([running])
})

test("opened without the play button, the timer page doesn't start one", async () => {
  const take = vi.fn(() => null)
  const { entries: stored } = await setup(undefined, take)

  await waitFor(() => expect(take).toHaveBeenCalledTimes(1))
  expect(screen.getByRole("button", { name: "Start timer" })).toBeTruthy()
  expect(stored().some((entry) => entry.endedAt === null)).toBe(false)
})

test("start, typing, labels, stop and delete all show before the server answers", async () => {
  const { user, entries: stored, hold } = await setup({ labels: [work, admin], entries: [todays[1]] })
  const release = hold()

  await user.click(screen.getByRole("button", { name: "Start timer" }))
  expect(screen.getByRole("timer", { name: "Elapsed time" })).toBeTruthy()
  const description = screen.getByRole("textbox", { name: "What are you working on?" })
  await user.type(description, "Offline work ")
  await pickLabel(user, "#wo", "Work")
  await user.click(screen.getByRole("button", { name: "Stop timer" }))

  expect(screen.getByRole("button", { name: "Start timer" })).toBeTruthy()
  expect(today().getByRole("button", { name: /^Change description of Offline work #Work at/ })).toBeTruthy()
  expect(today().getByText("Invoices")).toBeTruthy()

  await deleteRow(user, "Invoices")
  await waitFor(() => expect(screen.queryByText("Invoices")).toBeNull())
  expect(stored()).toEqual([todays[1]])

  release()
  await waitFor(() => expect(stored()).toHaveLength(1))
  await waitFor(() =>
    expect(stored()[0]).toMatchObject({ description: "Offline work #<label:work>", labelIds: ["work"] })
  )
  expect(stored()[0].endedAt).not.toBeNull()
})

test("a manual entry and a new label show at once, and save in order", async () => {
  const { user, entries: stored, labels, hold } = await setupHistory({ labels: [], entries: [] }, emptyHistoryQuery)
  const release = hold()

  await user.click(screen.getByRole("button", { name: "Add entry" }))
  const dialog = within(await screen.findByRole("dialog", { name: "Add entry" }))
  await user.click(dialog.getByRole("textbox", { name: "Entry description" }))
  await user.keyboard("Workshop ")
  await pickLabel(user, "#Client", /Create “Client”/)
  await user.click(dialog.getByRole("button", { name: "Save entry" }))

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(screen.getByRole("button", { name: /^Change description of Workshop #Client at/ })).toBeTruthy()
  expect(labelButton("Client")).toBeTruthy()
  expect(stored()).toEqual([])

  release()
  await waitFor(() => expect(stored()).toHaveLength(1))
  expect(stored()[0]).toMatchObject({
    description: `Workshop #<label:${labels()[0].id}>`,
    labelIds: [labels()[0].id],
  })
})

test("a change the server refuses is undone, with a message", async () => {
  const { user, entries: stored, failNextWrite } = await setupHistory()

  failNextWrite("Network down")
  await deleteRow(user, "Invoices")

  expect(await screen.findByText("Network down")).toBeTruthy()
  expect(await screen.findByText("Invoices")).toBeTruthy()
  expect(listed()).toBe(4)
  expect(stored()).toHaveLength(4)
})

test("writes reach the server in the order they were made, even when one is slow", async () => {
  const { user, entries: stored, labels, slowNextWrite } = await setupHistory({ labels: [], entries: [] }, emptyHistoryQuery)

  slowNextWrite()
  await user.click(screen.getByRole("button", { name: "Add entry" }))
  const dialog = within(await screen.findByRole("dialog", { name: "Add entry" }))
  await user.click(dialog.getByRole("textbox", { name: "Entry description" }))
  await pickLabel(user, "#Client", /Create “Client”/)
  await user.click(dialog.getByRole("button", { name: "Save entry" }))

  await waitFor(() => expect(stored()).toHaveLength(1))
  expect(stored()[0].labelIds).toEqual([labels()[0].id])
  expect(screen.queryByText("unknown label")).toBeNull()
})

test("a refresh that started before a change doesn't undo it on screen", async () => {
  const { user, entries: stored, holdReads } = await setupHistory()

  const release = holdReads()
  document.dispatchEvent(new Event("visibilitychange"))
  await deleteRow(user, "Invoices")
  await waitFor(() => expect(stored()).toHaveLength(3))

  release()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(screen.queryByText("Invoices")).toBeNull()
  expect(listed()).toBe(3)
})

test("start and stop send the moment the button was pressed, not when the server gets them", async () => {
  const { user, entries: stored, hold } = await setup({ labels: [], entries: [] })
  const release = hold()

  const beforeStart = Date.now()
  await user.click(screen.getByRole("button", { name: "Start timer" }))
  const afterStart = Date.now()
  await new Promise((resolve) => setTimeout(resolve, 30))
  const beforeStop = Date.now()
  await user.click(screen.getByRole("button", { name: "Stop timer" }))
  const afterStop = Date.now()
  await new Promise((resolve) => setTimeout(resolve, 30))

  release()
  await waitFor(() => expect(stored()[0]?.endedAt).toBeTruthy())
  const startedAt = Date.parse(stored()[0].startedAt)
  const endedAt = Date.parse(stored()[0].endedAt!)
  expect(startedAt).toBeGreaterThanOrEqual(beforeStart)
  expect(startedAt).toBeLessThanOrEqual(afterStart)
  expect(endedAt).toBeGreaterThanOrEqual(beforeStop)
  expect(endedAt).toBeLessThanOrEqual(afterStop)
})

test("pressing S starts the timer and pressing it again stops it", async () => {
  const { user, entries: stored } = await setup({ labels: [], entries: [] })

  expect(screen.getByRole("button", { name: "Start timer" }).getAttribute("aria-keyshortcuts")).toBe("S")
  await user.keyboard("s")
  expect(screen.getByRole("timer", { name: "Elapsed time" })).toBeTruthy()
  await waitFor(() => expect(stored()).toHaveLength(1))

  // Starting puts focus in the description, where S is a letter; Tab leaves the field.
  await user.tab()
  await user.keyboard("s")
  expect(screen.getByRole("button", { name: "Start timer" })).toBeTruthy()
  await waitFor(() => expect(stored()[0].endedAt).not.toBeNull())
})

test("holding S down toggles once, not over and over", async () => {
  const { user, entries: stored } = await setup({ labels: [], entries: [] })

  await user.keyboard("{s>5/}")
  expect(screen.getByRole("button", { name: "Stop timer" })).toBeTruthy()
  await waitFor(() => expect(stored()).toHaveLength(1))
  expect(stored()[0].endedAt).toBeNull()
})

test("typing an S in the description doesn't stop the timer", async () => {
  const { user, entries: stored } = await setup({ labels: [], entries: [] })
  await user.keyboard("s")
  const description = screen.getByRole("textbox", { name: "What are you working on?" })

  await user.type(description, "Sales sync")

  expect(description).toHaveProperty("textContent", "Sales sync")
  expect(screen.getByRole("button", { name: "Stop timer" })).toBeTruthy()
  await waitFor(() => expect(stored()[0].description).toBe("Sales sync"))
  expect(stored()[0].endedAt).toBeNull()
})

test("S does nothing while a dialog is open", async () => {
  const { user, entries: stored } = await setupHistory({ labels: [], entries: [entries[1]] })

  await user.click(screen.getByRole("button", { name: "Add entry" }))
  await screen.findByRole("dialog", { name: "Add entry" })
  // Out of the description, so S isn't typed into it.
  screen.getByRole("dialog").focus()
  await user.keyboard("s")

  expect(stored()).toEqual([entries[1]])
})







test("the history page opens with the period and labels from its URL", async () => {
  await setupHistory(undefined, { range: ["2026-11-10", "2026-11-10"], labelIds: ["admin"] })

  await waitFor(() => expect(listed()).toBe(1))
  expect(screen.getByText("Invoices")).toBeTruthy()
  // A span that isn't a week, month or year checks none of them.
  expect(screen.getByRole("heading", { name: "Nov 10" })).toBeTruthy()
  expect(screen.getByRole("radio", { name: "Week" }).getAttribute("aria-checked")).toBe("false")
  expect(labelButton("Admin").getAttribute("aria-pressed")).toBe("true")
})

test("changing the period or the labels reports the new query, for the URL", async () => {
  const { user, queries } = await setupHistory()

  await user.click(labelButton("Admin"))
  expect(queries.at(-1)).toEqual({ range: ["2026-11-09", "2026-11-15"], labelIds: ["admin"] })

  await user.click(screen.getByRole("radio", { name: "Month" }))
  expect(queries.at(-1)).toEqual({ range: ["2026-11-01", "2026-11-30"], labelIds: ["admin"] })
})

// ui-sdk picks a sheet for "(max-width: 640px) and (pointer: coarse)", a phone.
function pretendScreen(phone: boolean) {
  const original = window.matchMedia
  window.matchMedia = (query: string) =>
    ({
      matches: phone && /max-width|coarse/.test(query),
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList
  return () => {
    window.matchMedia = original
  }
}

test("on a phone the entry dialog is a bottom sheet", async () => {
  const restore = pretendScreen(true)
  try {
    const { user } = await setupHistory()
    await user.click(screen.getByRole("button", { name: "Add entry" }))
    const dialog = await screen.findByRole("dialog", { name: "Add entry" })
    expect(dialog.getAttribute("data-presentation")).toBe("sheet")
    await user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  } finally {
    restore()
  }
})

test("on a larger or mouse-driven screen it stays a centered dialog", async () => {
  const restore = pretendScreen(false)
  try {
    const { user } = await setupHistory()
    await user.click(screen.getByRole("button", { name: "Add entry" }))
    const dialog = await screen.findByRole("dialog", { name: "Add entry" })
    expect(dialog.getAttribute("data-presentation")).toBe("dialog")
    await user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  } finally {
    restore()
  }
})

// A timer that started 10 minutes ago, with the Work label.
const runningSince = (minutes: number, labelIds = ["work"]): Entry => ({
  id: "live",
  description: "Live work",
  labelIds,
  startedAt: new Date(Date.now() - minutes * 60_000).toISOString(),
  endedAt: null,
})

test("history lists the running timer, and its time keeps counting in the row and every total", async () => {
  useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval", "Date"] })
  // Midday, so the entry from hours ago is still today: early in the morning it'd be yesterday,
  // and the day's total would miss it.
  const midday = new Date()
  midday.setHours(12, 0, 0, 0)
  setSystemTime(midday)
  try {
    const today = new Date().toISOString()
    const finished: Entry = {
      id: "done",
      description: "Done today",
      labelIds: [],
      startedAt: new Date(Date.parse(today) - 3 * 3_600_000).toISOString(),
      endedAt: new Date(Date.parse(today) - 2 * 3_600_000).toISOString(),
    }
    await setupHistory({ labels: [work], entries: [finished, runningSince(10)] }, emptyHistoryQuery)

    const row = dayList().getByText("Live work").closest("[data-entry-id]") as HTMLElement
    expect(row.getAttribute("data-running")).toBe("")
    expect(row.textContent).toContain("now")
    expect(listed()).toBe(2)
    expect(total()).toBe("1h 10m")
    const byLabel = () => byLabelRows().map((row) => row?.replace(/\d+%.*$/, ""))
    expect(byLabel()).toEqual(["Work10m", "No label1h 00m"])

    await act(async () => {
      vi.advanceTimersByTime(5 * 60_000)
    })
    expect(within(row).getByText("15m")).toBeTruthy()
    expect(total()).toBe("1h 15m")
    expect(byLabel()).toEqual(["Work15m", "No label1h 00m"])
    const day = row.closest("[data-day]") as HTMLElement
    expect(within(day).getAllByText("1h 15m").length).toBeGreaterThan(0)
  } finally {
    vi.useRealTimers()
  }
})

test("the running row can't be opened: there is no button to edit or delete it", async () => {
  await setupHistory({ labels: [work], entries: [runningSince(10)] }, emptyHistoryQuery)

  expect(dayList().getByText("Live work")).toBeTruthy()
  expect(screen.queryByRole("button", { name: /^Edit Live work/ })).toBeNull()
})

test("the running timer is left out when it doesn't match the filters", async () => {
  await setupHistory({ labels: [work, admin], entries: [entries[1], runningSince(10)] }, { range: null, labelIds: ["admin"] })

  await waitFor(() => expect(listed()).toBe(0))
  expect(screen.queryByRole("list", { name: "Entries by day" })).toBeNull()
})

test("Today lists only today's entries, newest first, under today's total, with no day headers", async () => {
  const yesterday = { ...entries[0], id: "y", description: "Yesterday's work", startedAt: todayAt(-20), endedAt: todayAt(-19) }
  await setup({ labels: [work, admin], entries: [...todays, yesterday] })

  // 1h 30m + 30m + 1h + 15m.
  expect(today().getByText("3h 15m")).toBeTruthy()
  const rows = [...document.querySelectorAll(".entry-row")].map((row) => row.querySelector(".entry-desc")?.textContent)
  expect(rows).toEqual(["No description", "Planning", "Invoices", "Write report"])
  expect(screen.queryByText("Yesterday's work")).toBeNull()
  // One day: no day header to collapse, no collapse-all, and no History filters.
  expect(screen.queryByRole("list", { name: "Entries by day" })).toBeNull()
  expect(screen.queryByRole("button", { name: "Collapse all days" })).toBeNull()
  expect(screen.queryByRole("region", { name: "Summary" })).toBeNull()
})

test("nothing tracked today says so, and the total is zero", async () => {
  await setup({ labels: [], entries: [{ ...entries[0], startedAt: todayAt(-20), endedAt: todayAt(-19) }] })
  expect(today().getByText("0s")).toBeTruthy()
  expect(today().getByText("Nothing tracked today. Press Start to begin.")).toBeTruthy()
})

test("Today reads its entries with one request, and edits don't read them again", async () => {
  const fake = createFakeApi({ labels: [work, admin], entries: todays })
  const listEntries = vi.spyOn(fake.api, "listEntries")
  const user = userEvent.setup()
  render(
    <>
      <WithHeader>
        <TodayView api={fake.api} />
      </WithHeader>
      <OverlayHost />
    </>
  )
  await waitFor(() => expect(descriptionOf("Invoices")).toBeTruthy())
  expect(listEntries).toHaveBeenCalledTimes(1)

  await user.click(descriptionOf("Invoices"))
  await user.keyboard(" done{Enter}")
  await deleteRow(user, "Planning")
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(listEntries).toHaveBeenCalledTimes(1)
  expect(descriptionOf("Invoices done")).toBeTruthy()
})

test("Today lists the running timer first, and it and the total keep counting", async () => {
  useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval", "Date"] })
  // Midday, so the timer started 10 minutes ago is today's whatever time the tests run.
  const midday = new Date()
  midday.setHours(12, 0, 0, 0)
  setSystemTime(midday)
  try {
    await setup({ labels: [work], entries: [todays[0], runningSince(10)] })
    // 1h 30m before, and the 10 minutes running.
    expect(today().getByText("1h 40m")).toBeTruthy()

    const rows = today().getAllByText(/^(Live work|Write report)$/).map((item) => item.textContent)
    expect(rows).toEqual(["Live work", "Write report"])
    const row = today().getByText("Live work").closest("[data-entry-id]") as HTMLElement
    expect(row.getAttribute("data-running")).toBe("")
    expect(within(row).getByText("10m")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Edit Live work/ })).toBeNull()

    await act(async () => {
      vi.advanceTimersByTime(3 * 60_000)
    })
    expect(within(row).getByText("13m")).toBeTruthy()
    expect(today().getByText("1h 43m")).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
})

test("what's typed in the header shows in Today's row as it's typed", async () => {
  const { user } = await setup({ labels: [work], entries: [] })

  await user.click(screen.getByRole("button", { name: "Start timer" }))
  expect(today().getByText("No description")).toBeTruthy()
  await user.type(screen.getByRole("textbox", { name: "What are you working on?" }), "Planning")

  await waitFor(() => expect(today().getByText("Planning")).toBeTruthy())
})

test("days are points on a timeline: named by the day, with arrow keys between them", async () => {
  const { user } = await setupHistory()

  const timeline = screen.getByRole("list", { name: "Entries by day" })
  const days = within(timeline).getAllByRole("listitem", { name: /2026/ })
  expect(days).toHaveLength(2)
  expect(days[0].getAttribute("aria-label") ?? days[0].textContent).toMatch(/November 12, 2026/)
  expect(within(days[0]).getByRole("heading", { level: 2 })).toBeTruthy()
  expect(days[0].querySelector("time")?.getAttribute("dateTime")).toBe("2026-11-12")

  // One tab stop for the days: only the first day is in the tab order, and Tab goes into its entries.
  expect(days.map((day) => day.tabIndex)).toEqual([0, -1])
  days[0].focus()
  await user.keyboard("{ArrowDown}")
  expect(document.activeElement).toBe(days[1])
  await user.keyboard("{ArrowUp}")
  expect(document.activeElement).toBe(days[0])
  // Tab goes from the day to its collapse button, then into its entries.
  await user.tab()
  expect(document.activeElement?.textContent).toMatch(/November 12, 2026/)
  expect(document.activeElement?.getAttribute("aria-expanded")).toBe("true")
  await user.tab()
  expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Change start time of .* November 12, 2026$/)
})

const dayToggle = (day: RegExp) =>
  screen.getAllByRole("button", { name: day }).find((button) => button.hasAttribute("aria-expanded"))!

test("a day collapses and expands from its header, hiding its entries but keeping its total", async () => {
  const { user } = await setupHistory()

  const toggle = dayToggle(/November 10, 2026/)
  expect(toggle.getAttribute("aria-expanded")).toBe("true")
  expect(screen.getByText("Invoices")).toBeTruthy()

  await user.click(toggle)
  expect(toggle.getAttribute("aria-expanded")).toBe("false")
  await waitFor(() => expect(screen.queryByText("Invoices")).toBeNull())
  expect(screen.queryByText("Write report")).toBeNull()
  const day = toggle.closest("[data-day]") as HTMLElement
  expect(within(day).getByText("2h 00m")).toBeTruthy()
  // The other day is untouched.
  expect(screen.getByText("Planning")).toBeTruthy()
  // The summary still counts the hidden entries.
  expect(total()).toBe("3h 15m")

  await user.click(toggle)
  expect(toggle.getAttribute("aria-expanded")).toBe("true")
  expect(await screen.findByText("Invoices")).toBeTruthy()
})

const expanded = () =>
  within(screen.getByRole("list", { name: "Entries by day" }))
    .getAllByRole("button")
    .filter((button) => button.hasAttribute("aria-expanded"))
    .map((button) => button.getAttribute("aria-expanded"))

test("C collapses every day, and expands them all again", async () => {
  const { user } = await setupHistory()
  expect(expanded()).toEqual(["true", "true"])

  await user.keyboard("c")
  expect(expanded()).toEqual(["false", "false"])
  await waitFor(() => expect(screen.queryByText("Invoices")).toBeNull())
  expect(screen.queryByText("Planning")).toBeNull()

  await user.keyboard("c")
  expect(expanded()).toEqual(["true", "true"])
  expect(await screen.findByText("Invoices")).toBeTruthy()
})

test("with some days already collapsed, C collapses the rest; once all are, C expands them", async () => {
  const { user } = await setupHistory()

  await user.click(dayToggle(/November 10, 2026/))
  expect(expanded()).toEqual(["true", "false"])

  await user.keyboard("c")
  expect(expanded()).toEqual(["false", "false"])
  await user.keyboard("c")
  expect(expanded()).toEqual(["true", "true"])
})

test("C from inside a day's entries keeps focus in the list, on that day", async () => {
  const { user } = await setupHistory()

  startOf("Invoices").focus()
  await user.keyboard("c")

  expect(expanded()).toEqual(["false", "false"])
  const day = dayToggle(/November 10, 2026/).closest("[data-day]")
  expect(document.activeElement).toBe(day)
})

test("the shortcut is announced on the list", async () => {
  await setupHistory()
  expect(screen.getByRole("list", { name: "Entries by day" }).getAttribute("aria-keyshortcuts")).toBe("C")
})

test("typing a C in a field doesn't collapse anything", async () => {
  const { user } = await setupHistory()

  await user.click(descriptionOf("Invoices"))
  await user.keyboard("c")
  await user.keyboard("{Escape}")

  expect(dayToggle(/November 12, 2026/).getAttribute("aria-expanded")).toBe("true")
  expect(dayToggle(/November 10, 2026/).getAttribute("aria-expanded")).toBe("true")
})

test("a collapsed day stays collapsed when the list refreshes", async () => {
  const { user } = await setupHistory()

  await user.click(dayToggle(/November 10, 2026/))
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

  expect(dayToggle(/November 10, 2026/).getAttribute("aria-expanded")).toBe("false")
  expect(screen.queryByText("Invoices")).toBeNull()
})

const collapseAll = () => screen.getByRole("button", { name: "Collapse all days" })

test("the collapse-all toggle collapses every day, and is pressed while they're collapsed", async () => {
  const { user } = await setupHistory()
  expect(collapseAll().getAttribute("aria-pressed")).toBe("false")

  await user.click(collapseAll())
  expect(expanded()).toEqual(["false", "false"])
  expect(collapseAll().getAttribute("aria-pressed")).toBe("true")

  await user.click(collapseAll())
  expect(expanded()).toEqual(["true", "true"])
  expect(collapseAll().getAttribute("aria-pressed")).toBe("false")
})

test("the toggle follows C and the day headers", async () => {
  const { user } = await setupHistory()

  await user.keyboard("c")
  expect(collapseAll().getAttribute("aria-pressed")).toBe("true")

  // Opening one day means they're no longer all collapsed.
  await user.click(dayToggle(/November 10, 2026/))
  expect(collapseAll().getAttribute("aria-pressed")).toBe("false")

  // Collapsing it again by hand: all collapsed, so the toggle is pressed.
  await user.click(dayToggle(/November 10, 2026/))
  expect(collapseAll().getAttribute("aria-pressed")).toBe("true")
})


test("there's no collapse-all toggle without entries", async () => {
  await setupHistory({ labels: [], entries: [] })
  expect(screen.queryByRole("button", { name: "Collapse all days" })).toBeNull()
})

test.each(["{Enter}", "{Escape}"])("%s in the description leaves it and saves, so S then stops", async (key) => {
  const { user, entries: stored } = await setup({ labels: [], entries: [] })
  await user.click(screen.getByRole("button", { name: "Start timer" }))
  const description = screen.getByRole("textbox", { name: "What are you working on?" })
  await waitFor(() => expect(document.activeElement).toBe(description))

  await user.type(description, "Review")
  await user.keyboard(key)
  expect(document.activeElement).not.toBe(description)
  // Saved at once, not after the typing pause.
  await waitFor(() => expect(stored()[0]).toMatchObject({ description: "Review", endedAt: null }))

  await user.keyboard("s")
  expect(description).toHaveProperty("textContent", "Review")
  await waitFor(() => expect(stored()[0].endedAt).not.toBeNull())
  expect(screen.getByRole("button", { name: "Start timer" })).toBeTruthy()
})

test("Today has no history button; the History tab is the way there", async () => {
  await setup()
  expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy()
  expect(screen.queryByRole("link", { name: /history/i })).toBeNull()
  expect(screen.queryByRole("button", { name: /history/i })).toBeNull()
})

// The times in a row: buttons that turn into a time input in place.
const startOf = (name: string) => screen.getByRole("button", { name: new RegExp(`^Change start time of ${name} at`) })
const endOf = (name: string) => screen.getByRole("button", { name: new RegExp(`^Change end time of ${name} at`) })
const timeEditor = () => screen.getByRole("group", { name: /time of / })
const segment = (unit: string) => within(timeEditor()).getByRole("spinbutton", { name: unit })
const byId = (list: Entry[], id: string) => list.find((entry) => entry.id === id)!

test("pressing a row's start time edits it in place, and Enter saves it on the same day", async () => {
  const { user, entries: stored } = await setupHistory()

  await user.click(startOf("Invoices"))
  // No dialog: the time itself became the input, with focus on its hour.
  expect(screen.queryByRole("dialog")).toBeNull()
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))

  await user.keyboard("{ArrowDown}{Enter}")
  await waitFor(() => expect(byId(stored(), "e2").startedAt).toBe(at(10, 13)))
  // The end didn't move, and the seconds of the edited time are gone, as the input shows minutes.
  expect(byId(stored(), "e2").endedAt).toBe(at(10, 14, 30, 20))
  expect(screen.queryByRole("group", { name: /time of / })).toBeNull()
  // Focus goes back to the time, now showing the new value, and the duration follows.
  await waitFor(() => expect(document.activeElement).toBe(startOf("Invoices")))
  expect(startOf("Invoices").closest("li")?.textContent).toContain("1h 30m")
})

test("the end time saves when the input loses focus", async () => {
  const { user, entries: stored } = await setupHistory()

  await user.click(endOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}")
  await user.click(document.body)

  await waitFor(() => expect(byId(stored(), "e3").endedAt).toBe(at(12, 11)))
  expect(byId(stored(), "e3").startedAt).toBe(at(12, 9))
})

test("Escape puts the time back without saving", async () => {
  const { user, entries: stored } = await setupHistory()
  const before = stored()

  await user.click(startOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}{Escape}")

  expect(screen.queryByRole("group", { name: /time of / })).toBeNull()
  expect(stored()).toEqual(before)
  await waitFor(() => expect(document.activeElement).toBe(startOf("Planning")))
})

test("an end before the start isn't saved: the input stays open, marked invalid", async () => {
  const { user, entries: stored } = await setupHistory()
  const before = stored()

  await user.click(endOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  // 10:00 back two hours is 08:00, before the 09:00 start.
  await user.keyboard("{ArrowDown}{ArrowDown}{Enter}")

  expect(timeEditor().getAttribute("aria-invalid")).toBe("true")
  expect(stored()).toEqual(before)
  // Leaving it now drops the bad time instead of saving it.
  await user.click(document.body)
  expect(screen.queryByRole("group", { name: /time of / })).toBeNull()
  expect(stored()).toEqual(before)
})

test("the running row's start can be changed, as when it was started late; its end is now", async () => {
  const { user, entries: stored } = await setupHistory({ labels: [work], entries: [runningSince(10)] }, emptyHistoryQuery)

  expect(screen.queryByRole("button", { name: /^Change end time of Live work/ })).toBeNull()
  const before = Date.parse(stored()[0].startedAt)
  await user.click(screen.getByRole("button", { name: /^Change start time of Live work/ }))
  // Ten minutes earlier.
  const earlier = new Date(before - 10 * 60_000)
  const pad = (n: number) => String(n).padStart(2, "0")
  const hours = earlier.getHours()
  await user.keyboard(`${pad(hours % 12 || 12)}${pad(earlier.getMinutes())}${hours < 12 ? "A" : "P"}{Enter}`)

  await waitFor(() => expect(Date.parse(stored()[0].startedAt)).toBeLessThan(before - 9 * 60_000))
  expect(stored()[0].endedAt).toBeNull()
  // The header's clock follows.
  await waitFor(() => expect(screen.getByRole("timer", { name: "Elapsed time" }).textContent).toMatch(/^0:(19|20):/))
})

test("a running timer can't be moved to start in the future", async () => {
  const { user, entries: stored } = await setupHistory({ labels: [work], entries: [runningSince(10)] }, emptyHistoryQuery)
  const started = stored()[0].startedAt

  await user.click(screen.getByRole("button", { name: /^Change start time of Live work/ }))
  const later = new Date(Date.now() + 30 * 60_000)
  const pad = (n: number) => String(n).padStart(2, "0")
  const hours = later.getHours()
  await user.keyboard(`${pad(hours % 12 || 12)}${pad(later.getMinutes())}${hours < 12 ? "A" : "P"}{Enter}`)

  // A future time later today stays open and marked; past midnight it's earlier today, and saves.
  if (later.getDate() === new Date().getDate()) {
    expect(timeEditor().getAttribute("aria-invalid")).toBe("true")
    expect(stored()[0].startedAt).toBe(started)
  }
})

// Tab from the start time's last part goes straight into editing the end.
const parts = () => within(timeEditor()).getAllByRole("spinbutton")
// Tabs from the input's first part out past its last. The count is read first: the input can
// close on the last Tab.
async function tabOutOfStart(user: ReturnType<typeof userEvent.setup>) {
  const count = parts().length
  for (let i = 0; i < count; i++) await user.keyboard("{Tab}")
}

test("Tab from the start goes straight into editing the end, saving nothing yet", async () => {
  const { user, entries: stored } = await setupHistory()
  const before = stored()

  await user.click(startOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}")
  await tabOutOfStart(user)

  // The end is the input now, focused on its hour; the start shows what was typed, unsaved.
  expect(timeEditor().getAttribute("aria-label")).toMatch(/^End time of Planning/)
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  expect(startOf("Planning").textContent).toMatch(/^10:00/)
  expect(stored()).toEqual(before)
})

test("start and end Tabbed through together save as one, so an entry can move past its old end", async () => {
  const { user, entries: stored } = await setupHistory()

  // Planning, 9:00 AM–10:00 AM, becomes 11:00 AM–10:00 PM: the new start is after the old end,
  // which alone would be refused. The tests run on a 12-hour clock, so the end changes by its PM.
  await user.click(startOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}{ArrowUp}")
  await tabOutOfStart(user)
  expect(timeEditor().getAttribute("aria-invalid")).toBeNull()
  segment("AM/PM").focus()
  await user.keyboard("{ArrowUp}{Enter}")

  await waitFor(() =>
    expect(byId(stored(), "e3")).toMatchObject({ startedAt: at(12, 11), endedAt: at(12, 22) })
  )
  expect(screen.queryByRole("group", { name: /time of / })).toBeNull()
  await waitFor(() => expect(document.activeElement).toBe(endOf("Planning")))
})

test("Escape on the end after Tabbing from the start puts both times back", async () => {
  const { user, entries: stored } = await setupHistory()
  const before = stored()

  await user.click(startOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}")
  await tabOutOfStart(user)
  await user.keyboard("{ArrowUp}{Escape}")

  expect(screen.queryByRole("group", { name: /time of / })).toBeNull()
  expect(stored()).toEqual(before)
  expect(startOf("Planning").textContent).toBe(endOf("Planning").textContent?.replace(/10/, "09"))
})

test("Shift+Tab from the end goes back into the start, still one unsaved edit", async () => {
  const { user, entries: stored } = await setupHistory()
  const before = stored()

  await user.click(startOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}{ArrowUp}")
  await tabOutOfStart(user)
  await user.keyboard("{Shift>}{Tab}{/Shift}")

  // Back on the start's last part, with what was typed in it kept.
  expect(timeEditor().getAttribute("aria-label")).toMatch(/^Start time of Planning/)
  const all = parts()
  await waitFor(() => expect(document.activeElement).toBe(all[all.length - 1]))
  expect(segment("hour").getAttribute("aria-valuenow")).toBe("11")
  expect(stored()).toEqual(before)
})

test("an end before a Tabbed-in start stays open and saves neither", async () => {
  const { user, entries: stored } = await setupHistory()
  const before = stored()

  // Start 11:00, end left at 10:00.
  await user.click(startOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}{ArrowUp}")
  await tabOutOfStart(user)
  await user.keyboard("{Enter}")
  expect(timeEditor().getAttribute("aria-invalid")).toBe("true")

  // Tab out is refused too, and clicking away drops the whole edit.
  await tabOutOfStart(user)
  expect(timeEditor().getAttribute("aria-label")).toMatch(/^End time of Planning/)
  await user.click(document.body)
  expect(screen.queryByRole("group", { name: /time of / })).toBeNull()
  expect(stored()).toEqual(before)
})

test("Tab out of the end saves both and moves on to the next control as usual", async () => {
  const { user, entries: stored } = await setupHistory()

  await user.click(startOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}")
  await tabOutOfStart(user)
  await user.keyboard("{ArrowUp}")
  await tabOutOfStart(user)

  await waitFor(() =>
    expect(byId(stored(), "e3")).toMatchObject({ startedAt: at(12, 10), endedAt: at(12, 11) })
  )
  expect(screen.queryByRole("group", { name: /time of / })).toBeNull()
  // Focus left the times: it didn't chain into another time input.
  expect(document.activeElement?.closest(".entry-times")).toBeNull()
})

test("pressing the end directly edits it alone, as before", async () => {
  const { user, entries: stored } = await setupHistory()

  await user.click(endOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}{Shift>}{Tab}{/Shift}")

  // Shift+Tab from an end that wasn't reached from the start leaves the times and saves the end.
  await waitFor(() => expect(byId(stored(), "e3").endedAt).toBe(at(12, 11)))
  expect(screen.queryByRole("group", { name: /time of / })).toBeNull()
})

// Phones have no Tab: pressing the other time while one is open links them the same way.
test("pressing the end while the start is open edits it without saving the start", async () => {
  const { user, entries: stored } = await setupHistory()
  const before = stored()

  await user.click(startOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}{ArrowUp}")
  await user.click(endOf("Planning"))

  expect(timeEditor().getAttribute("aria-label")).toMatch(/^End time of Planning/)
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  // The start shows 11:00, after the 10:00 end, and isn't saved or refused yet.
  expect(startOf("Planning").textContent).toMatch(/^11:00/)
  expect(timeEditor().getAttribute("aria-invalid")).toBeNull()
  expect(stored()).toEqual(before)

  // Moving the end to 10 PM makes the pair valid, and Enter saves both at once.
  segment("AM/PM").focus()
  await user.keyboard("{ArrowUp}{Enter}")
  await waitFor(() =>
    expect(byId(stored(), "e3")).toMatchObject({ startedAt: at(12, 11), endedAt: at(12, 22) })
  )
})

test("pressing back on the start keeps the edit going, and Escape then puts both back", async () => {
  const { user, entries: stored } = await setupHistory()
  const before = stored()

  await user.click(startOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}")
  await user.click(endOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowUp}")
  await user.click(startOf("Planning"))

  expect(timeEditor().getAttribute("aria-label")).toMatch(/^Start time of Planning/)
  expect(segment("hour").getAttribute("aria-valuenow")).toBe("10")
  expect(endOf("Planning").textContent).toMatch(/^11:00/)
  expect(stored()).toEqual(before)

  await user.keyboard("{Escape}")
  expect(screen.queryByRole("group", { name: /time of / })).toBeNull()
  expect(stored()).toEqual(before)
})

test("pressing anywhere else still saves the open time", async () => {
  const { user, entries: stored } = await setupHistory()

  await user.click(startOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(segment("hour")))
  await user.keyboard("{ArrowDown}")
  // Another entry's time is elsewhere too: it saves this one, then opens that one alone.
  await user.click(startOf("Invoices"))

  await waitFor(() => expect(byId(stored(), "e3").startedAt).toBe(at(12, 8)))
  expect(timeEditor().getAttribute("aria-label")).toMatch(/^Start time of Invoices/)
})

// The description in a row: a button that turns into a text field in place.
const descriptionOf = (name: string) =>
  screen.getByRole("button", { name: new RegExp(`^Change description of ${name} at`) })
const descriptionField = () => screen.getByRole("textbox", { name: /^Description of / })

test("pressing a row's description edits it in place, and Enter saves it", async () => {
  const { user, entries: stored } = await setupHistory()

  await user.click(descriptionOf("Invoices"))
  expect(screen.queryByRole("dialog")).toBeNull()
  const field = descriptionField()
  await waitFor(() => expect(document.activeElement).toBe(field))
  expect(field).toHaveProperty("textContent", "Invoices")
  // The caret is at the end, ready to add to it: what's typed goes after the text.
  await user.keyboard(" for October")
  expect(field).toHaveProperty("textContent", "Invoices for October")
  await user.keyboard("{Enter}")
  await waitFor(() => expect(byId(stored(), "e2").description).toBe("Invoices for October"))
  // Only the description changed; it has no labels in it, so the entry has none.
  expect(byId(stored(), "e2")).toMatchObject({ labelIds: [], startedAt: at(10, 14, 0, 20) })
  expect(screen.queryByRole("textbox", { name: /^Description of / })).toBeNull()
  await waitFor(() => expect(document.activeElement).toBe(descriptionOf("Invoices for October")))
})

test("the description saves when it loses focus, trimmed", async () => {
  const { user, entries: stored } = await setupHistory()

  await user.click(descriptionOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(descriptionField()))
  await user.clear(descriptionField())
  await user.type(descriptionField(), "  Roadmap  ")
  await user.click(document.body)

  await waitFor(() => expect(byId(stored(), "e3").description).toBe("Roadmap"))
})

test("Escape puts the description back without saving", async () => {
  const { user, entries: stored } = await setupHistory()
  const before = stored()

  await user.click(descriptionOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(descriptionField()))
  await user.keyboard("{Backspace}{Backspace}{Escape}")

  expect(screen.queryByRole("textbox", { name: /^Description of / })).toBeNull()
  expect(stored()).toEqual(before)
  await waitFor(() => expect(document.activeElement).toBe(descriptionOf("Planning")))
})

test("a description can be cleared, and an empty one edited from its placeholder", async () => {
  const { user, entries: stored } = await setupHistory()

  await user.click(descriptionOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(descriptionField()))
  await user.clear(descriptionField())
  await user.keyboard("{Enter}")
  await waitFor(() => expect(byId(stored(), "e3").description).toBe(""))

  // e3 and e4 have no description now: both show the placeholder, and either can be filled in.
  const empty = screen.getAllByRole("button", { name: /^Change description of entry at/ })
  expect(empty.map((button) => button.textContent)).toEqual(["No description", "No description"])
  const untitled = empty.find((button) => button.closest('[data-entry-id="e4"]'))
  await user.click(untitled!)
  await waitFor(() => expect(descriptionField()).toHaveProperty("textContent", ""))
  await user.keyboard("Filed{Enter}")
  await waitFor(() => expect(byId(stored(), "e4").description).toBe("Filed"))
})

test("an unchanged description isn't saved again", async () => {
  const { user, entries: stored, api } = await setupHistory()
  const before = stored()
  const save = vi.spyOn(api, "saveEntry")

  await user.click(descriptionOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(descriptionField()))
  await user.keyboard("{Enter}")

  expect(save).not.toHaveBeenCalled()
  expect(stored()).toEqual(before)
})

test("the running row's description isn't editable in the list", async () => {
  await setupHistory({ labels: [work], entries: [runningSince(10)] }, emptyHistoryQuery)

  expect(dayList().getByText("Live work")).toBeTruthy()
  expect(screen.queryByRole("button", { name: /^Change description of Live work/ })).toBeNull()
})

// Labels live in the description: # opens a menu, and the chosen label is saved in the text.
test("# in the timer's description opens the labels, and picking one saves it in the text", async () => {
  const { user, entries: stored } = await setup({ labels: [work, admin], entries: [] })
  await user.click(screen.getByRole("button", { name: "Start timer" }))
  await waitFor(() => expect(document.activeElement).toBe(timerDescription()))

  await user.keyboard("working on #")
  await expectOptions(["Admin", "Work"])
  await user.keyboard("wo")
  await expectOptions(["Work", "Create “wo”"])
  await user.keyboard("{Enter} today")

  await waitFor(() =>
    expect(stored()[0]).toMatchObject({
      description: "working on #<label:work> today",
      labelIds: ["work"],
      endedAt: null,
    })
  )
  // The label is a chip in the text: the description reads with its name.
  expect(timerDescription().textContent).toContain("Work")
  expect(timerDescription().textContent).not.toContain("#<label:")
})

test("a name no label has can be created from the menu, and goes in the text", async () => {
  const { user, entries: stored, labels } = await setup({ labels: [work], entries: [] })
  await user.click(screen.getByRole("button", { name: "Start timer" }))
  await waitFor(() => expect(document.activeElement).toBe(timerDescription()))

  await user.keyboard("#backend")
  await expectOptions(["Create “backend”"])
  await user.keyboard("{Enter}")

  const created = labels().find((label) => label.name === "backend")
  expect(created?.color).toMatch(/^#[0-9a-f]{6}$/)
  await waitFor(() =>
    expect(stored()[0]).toMatchObject({
      description: `#<label:${created?.id}>`,
      labelIds: [created?.id],
    })
  )
})

test("an exact name, in any case, offers no Create", async () => {
  const { user, labels } = await setup({ labels: [work], entries: [] })
  await user.click(screen.getByRole("button", { name: "Start timer" }))
  await waitFor(() => expect(document.activeElement).toBe(timerDescription()))

  await user.keyboard("#work")
  await expectOptions(["Work"])
  await user.keyboard("{Enter}")
  expect(labels()).toEqual([work])
})

test("#text typed without picking from the menu stays text, like a PR number", async () => {
  const { user, entries: stored, labels } = await setup({ labels: [work], entries: [] })
  await user.click(screen.getByRole("button", { name: "Start timer" }))
  await waitFor(() => expect(document.activeElement).toBe(timerDescription()))

  // A space, or Escape, leaves the menu without choosing.
  await user.keyboard("review PR #12 ")
  await user.keyboard("and #work{Escape} done")
  await user.click(document.body)

  await waitFor(() =>
    expect(stored()[0]).toMatchObject({ description: "review PR #12 and #work done", labelIds: [] })
  )
  expect(labels()).toEqual([work])
})

test("a label's place in the text is kept, and shows as a chip in the list", async () => {
  const labelled: Entry = {
    id: "l1",
    description: "working on #<label:work> with #<label:admin> today",
    labelIds: ["work", "admin"],
    startedAt: at(10, 9),
    endedAt: at(10, 10),
  }
  await setupHistory({ labels: [work, admin], entries: [labelled] })

  const description = descriptionOf("working on #Work with #Admin today")
  expect(description.textContent).toBe("working on Work with Admin today")
  expect([...description.querySelectorAll(".desc-chip")].map((chip) => chip.textContent)).toEqual([
    "Work",
    "Admin",
  ])
  // No separate list of labels under the description.
  expect(description.closest("[data-entry-id]")?.textContent?.match(/Work/g)).toHaveLength(1)
})

test("removing a label's chip in a row removes the label from the entry", async () => {
  const labelled: Entry = {
    id: "l1",
    description: "planning #<label:work>",
    labelIds: ["work"],
    startedAt: at(10, 9),
    endedAt: at(10, 10),
  }
  const { user, entries: stored } = await setupHistory({ labels: [work, admin], entries: [labelled] })

  await user.click(descriptionOf("planning #Work"))
  await waitFor(() => expect(document.activeElement).toBe(descriptionField()))
  await user.keyboard("{Backspace}{Enter}")

  await waitFor(() => expect(byId(stored(), "l1")).toMatchObject({ description: "planning", labelIds: [] }))
})

test("labels can be added while editing a row, at the caret", async () => {
  const { user, entries: stored } = await setupHistory()

  await user.click(descriptionOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(descriptionField()))
  await pickLabel(user, " #ad", "Admin")
  // Choosing from the menu keeps the edit going: it isn't a click away.
  expect(descriptionField()).toBeTruthy()
  await user.keyboard("{Enter}")

  await waitFor(() =>
    expect(byId(stored(), "e3")).toMatchObject({
      description: "Planning #<label:admin>",
      labelIds: ["admin"],
    })
  )
})

test("Escape with the label menu open only closes the menu", async () => {
  const { user, entries: stored } = await setupHistory()
  const before = stored()

  await user.click(descriptionOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(descriptionField()))
  await user.keyboard(" #ad")
  await expectOptions(["Admin", "Create “ad”"])
  await user.keyboard("{Escape}")

  expect(screen.queryByRole("option")).toBeNull()
  expect(descriptionField()).toBeTruthy()
  await user.keyboard("{Escape}")
  expect(screen.queryByRole("textbox", { name: /^Description of / })).toBeNull()
  expect(stored()).toEqual(before)
})

test("a label that no longer exists shows as unknown, not as its id", async () => {
  const orphan: Entry = {
    id: "o1",
    description: "old #<label:gone>",
    labelIds: [],
    startedAt: at(10, 9),
    endedAt: at(10, 10),
  }
  await setupHistory({ labels: [work], entries: [orphan] })

  const description = descriptionOf("old #unknown label")
  expect(description.textContent).toBe("old unknown label")
  expect(description.querySelector(".desc-chip")?.hasAttribute("data-unknown")).toBe(true)
})

test("a long description wraps instead of being cut off", async () => {
  const long = "Review the quarterly numbers with finance, then write up the notes for the board meeting"
  await setupHistory({
    labels: [],
    entries: [{ id: "w1", description: long, labelIds: [], startedAt: at(10, 9), endedAt: at(10, 10) }],
  })
  const description = screen.getByRole("button", { name: /^Change description of Review the quarterly/ })
  expect(description.textContent).toBe(long)
  expect(description.className).not.toMatch(/truncate/)
})

// Delete is the trash at the end of a row, with Undo instead of a confirmation.
test("the trash deletes an entry at once, and Undo puts it back as it was", async () => {
  const { user, entries: stored } = await setupHistory()

  await deleteRow(user, "Invoices")
  await waitFor(() => expect(stored().map((entry) => entry.id)).toEqual(["e1", "e3", "e4"]))
  expect(screen.queryByText("Invoices")).toBeNull()
  expect(listed()).toBe(3)

  await waitFor(() => expect(screen.getAllByText("Deleted “Invoices”").length).toBeGreaterThan(0))
  // The toast region lists each toast once on screen and once for screen readers: either works.
  await user.click(screen.getAllByRole("button", { name: "Undo" })[0])

  await waitFor(() => expect(byId(stored(), "e2")).toEqual(entries[1]))
  expect(await screen.findByText("Invoices")).toBeTruthy()
  expect(listed()).toBe(4)
})

// Swipes a row toward the start with a finger, the way a phone sends it.
function swipeRow(name: string, distance: number) {
  const row = screen
    .getByRole("button", { name: new RegExp(`^Change description of ${name} at`) })
    .closest("li") as HTMLElement
  row.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 300, height: 60 })
  const actions = row.querySelector<HTMLElement>(".entry-swipe-actions")!
  actions.getBoundingClientRect = () => DOMRect.fromRect({ x: 220, y: 0, width: 80, height: 60 })
  Object.defineProperty(actions, "offsetWidth", { value: 80 })
  const at = (x: number) => ({ pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: x, clientY: 30 })
  const content = row.querySelector<HTMLElement>(".entry-swipe-content")!
  fireEvent.pointerDown(content, at(280))
  for (let step = 1; step <= 10; step++) fireEvent.pointerMove(content, at(280 - (distance * step) / 10))
  fireEvent.pointerUp(content, at(280 - distance))
  return row
}

test("on a phone, swiping a row past half its width deletes it at once", async () => {
  const { entries: stored } = await setupHistory()

  swipeRow("Invoices", 200)
  await waitFor(() => expect(stored().map((entry) => entry.id)).toEqual(["e1", "e3", "e4"]))
  await waitFor(() => expect(screen.getAllByText("Deleted “Invoices”").length).toBeGreaterThan(0))
})

test("on a phone, a short swipe shows Delete without deleting, and a mouse drag doesn't swipe", async () => {
  const { user, entries: stored } = await setupHistory()

  const row = swipeRow("Invoices", 90)
  const content = row.querySelector<HTMLElement>(".entry-swipe-content")!
  await waitFor(() => expect(content.dataset.swipe).toBe("end"))
  expect(stored()).toHaveLength(4)
  await user.click(row.querySelector<HTMLElement>(".entry-swipe-delete")!)
  await waitFor(() => expect(stored().map((entry) => entry.id)).toEqual(["e1", "e3", "e4"]))

  const other = screen
    .getByRole("button", { name: /^Change description of Planning at/ })
    .closest("li")!
  const mouse = (x: number) => ({ pointerId: 2, pointerType: "mouse", button: 0, clientX: x, clientY: 30 })
  const otherContent = other.querySelector<HTMLElement>(".entry-swipe-content")!
  fireEvent.pointerDown(otherContent, mouse(280))
  for (let x = 260; x >= 40; x -= 20) fireEvent.pointerMove(otherContent, mouse(x))
  fireEvent.pointerUp(otherContent, mouse(40))
  expect(otherContent.dataset.swipe).toBeUndefined()
  expect(stored()).toHaveLength(3)
})

test("Email report sends the filters on screen, and says where the report went", async () => {
  const send = vi.fn<EmailReport>(async () => ({ ok: true, to: "me@example.com", left: 3 }))
  const { user } = await setupHistory(
    undefined,
    { range: ["2026-11-10", "2026-11-12"], labelIds: ["work"] },
    send
  )

  await user.click(screen.getByRole("button", { name: "Email report" }))
  expect(send).toHaveBeenCalledWith(
    "from=2026-11-10&to=2026-11-12&label=work",
    expect.any(String),
    expect.any(String)
  )
  await waitFor(() => expect(screen.getAllByText("Report sent to me@example.com").length).toBeGreaterThan(0))
})

test("a sent report says how many are left this month, and the last one turns the button off", async () => {
  let left = 1
  const send = vi.fn<EmailReport>(async () => ({ ok: true, to: "me@example.com", left: left-- }))
  const { user } = await setupHistory(undefined, undefined, send)

  await user.click(screen.getByRole("button", { name: "Email report" }))
  await waitFor(() => expect(screen.getAllByText("1 more report this month.").length).toBeGreaterThan(0))
  expect(screen.getByRole("button", { name: "Email report" }).getAttribute("aria-disabled")).toBeNull()

  await user.click(screen.getByRole("button", { name: "Email report" }))
  await waitFor(() => expect(screen.getAllByText("That was the last one this month.").length).toBeGreaterThan(0))
  const button = screen.getByRole("button", { name: "Email report" })
  expect(button.getAttribute("aria-disabled")).toBe("true")
  expect(button.getAttribute("title")).toBe("No reports left this month")
  await user.click(button)
  expect(send).toHaveBeenCalledTimes(2)
})

test("over the month's limit, the report isn't sent, it says so, and the button turns off", async () => {
  const send = vi.fn<EmailReport>(async () => ({
    ok: false,
    limitReached: true,
    error: "You've emailed 5 reports this month, the most there can be. You can send more next month.",
  }))
  const { user } = await setupHistory(undefined, undefined, send)

  await user.click(screen.getByRole("button", { name: "Email report" }))
  await waitFor(() => expect(screen.getAllByText(/emailed 5 reports this month/).length).toBeGreaterThan(0))
  expect(screen.getByRole("button", { name: "Email report" }).getAttribute("aria-disabled")).toBe("true")
})

test("a report that can't be sent says why", async () => {
  const send = vi.fn<EmailReport>(async () => ({ ok: false, error: "Emailing reports isn't set up yet." }))
  const { user } = await setupHistory(undefined, undefined, send)

  await user.click(screen.getByRole("button", { name: "Email report" }))
  await waitFor(() =>
    expect(screen.getAllByText("Emailing reports isn't set up yet.").length).toBeGreaterThan(0)
  )
})

test("there's no Email report without entries", async () => {
  await setupHistory({ labels: [work], entries: [] }, undefined, async () => ({ ok: true, to: "x", left: 4 }))
  expect(screen.queryByRole("button", { name: "Email report" })).toBeNull()
})

test("the running row has no trash", async () => {
  await setupHistory({ labels: [work], entries: [runningSince(10)] }, emptyHistoryQuery)
  expect(dayList().getByText("Live work")).toBeTruthy()
  expect(screen.queryByRole("button", { name: /^Delete / })).toBeNull()
})

test("rows don't open a dialog: there's no edit button, only the times, description and trash", async () => {
  const { user } = await setupHistory()

  expect(screen.queryByRole("button", { name: /^Edit / })).toBeNull()
  const row = startOf("Planning").closest("[data-entry-id]") as HTMLElement
  expect(within(row).getAllByRole("button").map((button) => button.getAttribute("aria-label")?.split(" of ")[0])).toEqual([
    "Change start time",
    "Change end time",
    "Change description",
    "Delete Planning at 9:00 AM, Thursday, November 12, 2026".split(" of ")[0],
  ])
  await user.click(within(row).getByText("1h 00m"))
  expect(screen.queryByRole("dialog")).toBeNull()
})

// The dialog only adds entries now.
test("the add dialog takes labels in its description, and checks the times", async () => {
  // Mid-morning, so two hours back from the end stays before the start: at 1 PM, on a 12-hour
  // clock, the hour goes 1, 12, 11 and stays PM, which is after the start.
  // Only the clock is set: Bun's fake timers would hold setTimeout too, which the dialog and
  // user-event wait on.
  const morning = new Date()
  morning.setHours(10, 0, 0, 0)
  setSystemTime(morning)
  try {
    const { user, entries: stored } = await setupHistory({ labels: [work], entries: [] })

    await user.click(screen.getByRole("button", { name: "Add entry" }))
    const dialog = within(await screen.findByRole("dialog", { name: "Add entry" }))
    expect(dialog.queryByRole("button", { name: "Delete" })).toBeNull()
    await user.click(dialog.getByRole("textbox", { name: "Entry description" }))
    await user.keyboard("Workshop ")
    await pickLabel(user, "#wo", "Work")

    // An end before the start is refused.
    const end = within(dialog.getByRole("group", { name: "Ended at" }))
    const start = within(dialog.getByRole("group", { name: "Started at" }))
    const startHour = start.getByRole("spinbutton", { name: /hour/i }).getAttribute("aria-valuenow")
    await user.click(end.getByRole("spinbutton", { name: /hour/i }))
    await user.keyboard(`{ArrowDown}{ArrowDown}`)
    await user.click(dialog.getByRole("button", { name: "Save entry" }))
    expect(await dialog.findByText("The end can't be before the start.")).toBeTruthy()
    expect(stored()).toEqual([])

    await user.click(end.getByRole("spinbutton", { name: /hour/i }))
    await user.keyboard(`{ArrowUp}{ArrowUp}`)
    await user.click(dialog.getByRole("button", { name: "Save entry" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await waitFor(() =>
      expect(stored()[0]).toMatchObject({ description: "Workshop #<label:work>", labelIds: ["work"] })
    )
    expect(startHour).toBeTruthy()
  } finally {
    setSystemTime()
  }
})

test("Cancel closes the add dialog without saving", async () => {
  const { user, entries: stored } = await setupHistory({ labels: [], entries: [] })

  await user.click(screen.getByRole("button", { name: "Add entry" }))
  const dialog = within(await screen.findByRole("dialog", { name: "Add entry" }))
  await user.click(dialog.getByRole("textbox", { name: "Entry description" }))
  await user.keyboard("Not this")
  await user.click(dialog.getByRole("button", { name: "Cancel" }))

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(stored()).toEqual([])
})

test("an unknown label shows as unknown in the editor too, and stays as it was when saved", async () => {
  const orphan: Entry = {
    id: "o1",
    description: "old #<label:gone>",
    labelIds: [],
    startedAt: at(10, 9),
    endedAt: at(10, 10),
  }
  const { user, entries: stored } = await setupHistory({ labels: [work], entries: [orphan] })

  await user.click(descriptionOf("old #unknown label"))
  await waitFor(() => expect(document.activeElement).toBe(descriptionField()))
  expect(descriptionField().textContent).toContain("unknown label")
  expect(descriptionField().textContent).not.toContain("gone")
  await user.keyboard(" more{Enter}")

  await waitFor(() => expect(byId(stored(), "o1").description).toBe("old #<label:gone> more"))
})

test("a label used twice in a description is on the entry once", async () => {
  const { user, entries: stored } = await setupHistory()

  await user.click(descriptionOf("Planning"))
  await waitFor(() => expect(document.activeElement).toBe(descriptionField()))
  await pickLabel(user, " #ad", "Admin")
  await pickLabel(user, " and #ad", "Admin")
  await user.keyboard("{Enter}")

  await waitFor(() =>
    expect(byId(stored(), "e3")).toMatchObject({
      description: "Planning #<label:admin> and #<label:admin>",
      labelIds: ["admin"],
    })
  )
})


test("the whole day header is the button: pressing its total or its dots toggles the day", async () => {
  const { user } = await setupHistory()
  const toggle = dayToggle(/November 10, 2026/)
  const day = toggle.closest("[data-day]") as HTMLElement

  // The total is inside the button, and its name is still just the date.
  expect(toggle.querySelector(".day-total")?.textContent).toBe("2h 00m")
  expect(toggle.getAttribute("aria-labelledby")).toBe(toggle.querySelector("time")?.id ?? null)
  // Screen readers get the total once, from the day's description, not from the visible copy.
  expect(toggle.querySelector(".day-total")?.getAttribute("aria-hidden")).toBe("true")
  expect(screen.getAllByText(/^2h 00m tracked/)).toHaveLength(1)

  await user.click(within(day).getByText("2h 00m"))
  expect(toggle.getAttribute("aria-expanded")).toBe("false")
  // Collapsed, the day's labels show in the button: the top one by name, then dots. Pressing
  // either opens it again.
  expect(toggle.querySelector(".day-label-name")?.textContent).toBe("Work")
  const dots = [...toggle.querySelectorAll<HTMLElement>(".day-label-dot")]
  expect(dots.map((dot) => dot.title)).toEqual(["Admin"])
  await user.click(dots[0])
  expect(toggle.getAttribute("aria-expanded")).toBe("true")
})

// The History page starts with what the server read: no loading text, and in the browser only the
// running timer is read, and the periods around this one, ahead of the arrows.
test("History starts with the server's data, and reads only the running timer itself", async () => {
  const { filterKey } = await import("@/lib/history-query")
  const fake = createFakeApi({ labels: [work, admin], entries: [...entries, runningSince(10)] })
  const listEntries = vi.spyOn(fake.api, "listEntries")
  const listLabels = vi.spyOn(fake.api, "listLabels")
  const getRunning = vi.spyOn(fake.api, "getRunning")
  const finished = entries.filter((entry) => entry.endedAt !== null)
  const week = fixtureWeek.range!
  const { rangeToInstants } = await import("@/lib/time")
  const { from, to } = rangeToInstants(week)
  const initial = { filterKey: filterKey(from, to, []), labels: [work, admin], entries: finished, previous: [] }

  render(<HistoryView api={fake.api} query={fixtureWeek} onQueryChange={() => {}} initial={initial} />)

  // On the first render, before any request answers.
  expect(screen.queryByText("Loading entries…")).toBeNull()
  expect(screen.getByText("Invoices")).toBeTruthy()
  // The running timer is read fresh, and shows when it's in the period.
  await waitFor(() => expect(getRunning).toHaveBeenCalledTimes(1))
  expect(listLabels).not.toHaveBeenCalled()
  // Neither this week nor the one before, its comparison, which the server read too.
  const { previousRange } = await import("@/lib/period")
  const before = rangeToInstants(previousRange(week))
  await new Promise((resolve) => setTimeout(resolve, 50))
  for (const read of [from, before.from]) {
    expect(listEntries).not.toHaveBeenCalledWith(expect.objectContaining({ from: read }))
  }
})

// The server renders the page without the store ever being seeded, since that happens in a layout
// effect, which it doesn't run: the labels it read are used meanwhile, so its HTML already has the
// time by label, and nothing appears and pushes the list down once the browser takes over.
test("History's HTML from the server already has the time by label", async () => {
  const { renderToString } = await import("react-dom/server")
  const { filterKey } = await import("@/lib/history-query")
  const { rangeToInstants } = await import("@/lib/time")
  const fake = createFakeApi({ labels: [work, admin], entries })
  const week = fixtureWeek.range!
  const { from, to } = rangeToInstants(week)
  const finished = entries.filter((entry) => entry.endedAt !== null)
  const initial = { filterKey: filterKey(from, to, []), today: "2026-11-15", labels: [work, admin], entries: finished, previous: [] }

  const html = renderToString(
    <TrackerProvider>
      <HistoryView api={fake.api} query={fixtureWeek} onQueryChange={() => {}} initial={initial} />
    </TrackerProvider>
  )
  expect(html).toContain('aria-label="Time by label"')
  expect(html).toContain("Invoices")
})

test("server data for other filters, like days read before the time zone was known, isn't used", async () => {
  const { filterKey } = await import("@/lib/history-query")
  const { TimeZoneProvider } = await import("@/components/time-zone")
  const fake = createFakeApi({ labels: [work, admin], entries })
  const listEntries = vi.spyOn(fake.api, "listEntries")
  const query = { range: ["2026-11-10", "2026-11-10"] as [string, string], labelIds: [] }
  // Nov 10 read as UTC days, as a server that didn't know the zone yet reads it. The page shows
  // São Paulo's days, which start three hours later: the server's empty read is for other
  // instants, so the page reads its own. Pinned, not the machine's zone, which may be UTC itself.
  const initial = { filterKey: filterKey("2026-11-10T00:00:00.000Z", "2026-11-11T00:00:00.000Z", []), labels: [], entries: [] }

  render(
    <TimeZoneProvider timeZone="America/Sao_Paulo">
      <HistoryView api={fake.api} query={query} onQueryChange={() => {}} initial={initial} />
    </TimeZoneProvider>
  )

  await waitFor(() =>
    expect(listEntries).toHaveBeenCalledWith(
      expect.objectContaining({ from: "2026-11-10T03:00:00.000Z", to: "2026-11-11T03:00:00.000Z" })
    )
  )
  // Invoices, at 2 PM UTC on the 10th, is 11 AM in São Paulo: in the day the page shows.
  expect(await screen.findByText("Invoices")).toBeTruthy()
})

test("server data read for the same instants is used, with no read of its own", async () => {
  const { filterKey } = await import("@/lib/history-query")
  const { TimeZoneProvider } = await import("@/components/time-zone")
  const fake = createFakeApi({ labels: [work, admin], entries })
  const listEntries = vi.spyOn(fake.api, "listEntries")
  const query = { range: ["2026-11-10", "2026-11-10"] as [string, string], labelIds: [] }
  // The server read São Paulo's Nov 10, as the page shows it: what it read is used as it is.
  const initial = {
    filterKey: filterKey("2026-11-10T03:00:00.000Z", "2026-11-11T03:00:00.000Z", []),
    timeZone: "America/Sao_Paulo",
    labels: [work, admin],
    entries: [{ ...entries[1], description: "From the server" }],
    previous: [],
  }

  render(
    <TimeZoneProvider timeZone="America/Sao_Paulo">
      <HistoryView api={fake.api} query={query} onQueryChange={() => {}} initial={initial} />
    </TimeZoneProvider>
  )

  expect(screen.getByText("From the server")).toBeTruthy()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(listEntries).not.toHaveBeenCalledWith(
    expect.objectContaining({ from: "2026-11-10T03:00:00.000Z", to: "2026-11-11T03:00:00.000Z" })
  )
})

test("once a run of writes reaches the server, the page says so, to clear cached pages", async () => {
  const fake = createFakeApi({ labels: [work, admin], entries })
  const settled = vi.fn()
  const user = userEvent.setup()
  render(
    <>
      <HistoryView api={fake.api} query={fixtureWeek} onQueryChange={() => {}} onWritesSettled={settled} />
      <OverlayHost />
    </>
  )
  await screen.findByText("Invoices")
  const release = fake.hold()
  await user.click(descriptionOf("Invoices"))
  await user.keyboard(" sent{Enter}")
  await user.click(descriptionOf("Planning"))
  await user.keyboard(" done{Enter}")
  expect(settled).not.toHaveBeenCalled()

  release()
  // Once for the two writes together, after both landed.
  await waitFor(() => expect(settled).toHaveBeenCalledTimes(1))
  expect(byId(fake.entries(), "e2").description).toBe("Invoices sent")
})

// What the server read for Today, as getTodayData gives it: today in the browser's own zone.
async function todayData(labels: Label[], todaysEntries: Entry[], running: Entry | null) {
  const { filterKey } = await import("@/lib/history-query")
  const { dateKey, rangeToInstantsIn } = await import("@/lib/time")
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const day = dateKey(new Date(), timeZone)
  const { from, to } = rangeToInstantsIn([day, day], timeZone)
  return { filterKey: filterKey(from, to, []), timeZone, today: day, labels, running, entries: todaysEntries }
}

// Today starts with what the server read, running timer included, and reads the timer again.
test("Today starts with the server's data, running timer and all, then checks the timer", async () => {
  const { TodayRoute } = await import("@/components/today-route")
  const { ApiProvider } = await import("@/components/api-context")
  const fake = createFakeApi({ labels: [work], entries: [...todays, runningSince(10)] })
  const listEntries = vi.spyOn(fake.api, "listEntries")
  const getRunning = vi.spyOn(fake.api, "getRunning")
  const initial = await todayData([work], todays, runningSince(10))

  render(
    <ApiProvider api={fake.api}>
      <WithHeader>
        <TodayRoute initial={initial} />
      </WithHeader>
    </ApiProvider>
  )

  // On the first render, before any request answers: the header already shows Stop, and Today its entries.
  expect(screen.getByRole("button", { name: "Stop timer" })).toBeTruthy()
  expect(screen.queryByText("Loading entries…")).toBeNull()
  expect(today().getByText("Invoices")).toBeTruthy()
  await waitFor(() => expect(getRunning).toHaveBeenCalledTimes(1))
  expect(listEntries).not.toHaveBeenCalled()
})

test("a timer stopped elsewhere shows as stopped once the page checks it", async () => {
  const { TodayRoute } = await import("@/components/today-route")
  const { ApiProvider } = await import("@/components/api-context")
  // The server's data says running; the database, by now, has it stopped.
  const stopped = { ...runningSince(10), endedAt: new Date().toISOString() }
  const fake = createFakeApi({ labels: [work], entries: [stopped] })
  const initial = await todayData([work], [], runningSince(10))

  render(
    <ApiProvider api={fake.api}>
      <WithHeader>
        <TodayRoute initial={initial} />
      </WithHeader>
    </ApiProvider>
  )

  expect(screen.getByRole("button", { name: "Stop timer" })).toBeTruthy()
  expect(await screen.findByRole("button", { name: "Start timer" })).toBeTruthy()
})


test("Stop in the header ends the timer on any page, and the page's list follows at once", async () => {
  const { user, entries: stored } = await setupHistory(
    { labels: [work], entries: [runningSince(10)] },
    emptyHistoryQuery
  )

  expect(dayList().getByText("Live work").closest("[data-running]")).not.toBeNull()
  await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "Stop timer" }))

  // The row is a finished entry now, before the write lands.
  expect(dayList().getByText("Live work").closest("[data-running]")).toBeNull()
  expect(within(screen.getByRole("banner")).getByRole("button", { name: "Start timer" })).toBeTruthy()
  await waitFor(() => expect(stored()[0].endedAt).not.toBeNull())
})

test("on a phone, the running timer opens a sheet to edit; Start opens it with the description focused", async () => {
  const restore = pretendScreen(true)
  try {
    const { user, entries: stored } = await setup({ labels: [work], entries: [] })

    await user.click(screen.getByRole("button", { name: "Start timer" }))
    // Start opens the sheet, with the caret in the description.
    const sheet = await screen.findByRole("dialog")
    const description = within(sheet).getByRole("textbox", { name: "What are you working on?" })
    await waitFor(() => expect(document.activeElement).toBe(description))
    await user.keyboard("Phone task{Enter}")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await waitFor(() => expect(stored()[0].description).toBe("Phone task"))

    // The header shows it, and tapping it opens the sheet again, this time without a keyboard.
    const open = within(screen.getByRole("banner")).getByRole("button", { name: "Edit timer: Phone task" })
    await user.click(open)
    const again = await screen.findByRole("dialog")
    expect(document.activeElement).not.toBe(within(again).getByRole("textbox", { name: "What are you working on?" }))

    await user.click(within(again).getByRole("button", { name: "Stop" }))
    await waitFor(() => expect(stored()[0].endedAt).not.toBeNull())
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  } finally {
    restore()
  }
})

test("a timer started on one page shows on the next at once, before that page reads it", async () => {
  const fake = createFakeApi({ labels: [work], entries: [] })
  const user = userEvent.setup()
  function App() {
    const [page, setPage] = useState<"track" | "history">("track")
    return (
      <WithHeader>
        <button type="button" onClick={() => setPage("history")}>
          Go to History
        </button>
        {page === "track" ? (
          <TodayView api={fake.api} />
        ) : (
          <HistoryView api={fake.api} query={emptyHistoryQuery} onQueryChange={() => {}} />
        )}
      </WithHeader>
    )
  }
  render(<App />)
  await user.click(await screen.findByRole("button", { name: "Start timer" }))
  await screen.findByRole("button", { name: "Stop timer" })
  await waitFor(() => expect(fake.entries()).toHaveLength(1))

  // History's reads are held: what the header shows comes from the page before.
  const release = fake.holdReads()
  await user.click(screen.getByRole("button", { name: "Go to History" }))
  expect(screen.getByRole("button", { name: "Stop timer" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Start timer" })).toBeNull()
  release()
})

test("an agent can work History: the period, its arrows, a label, and Show all", async () => {
  const { queries } = await setupHistory()

  const labels = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "toast")
    .map((entry) => entry.label)
  for (const label of ["Period", "Previous period", "Next period", "Pick dates", "Only Work: 2h 30m"]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label)
  }

  // Steps run back to back, each building on the one before it, before the page renders between
  // them: the month, then the one before it, then the one after, back to November.
  const result = await agent.act({
    steps: [
      { ref: "Only Work", action: "setPressed", args: [true] },
      { ref: "Period", action: "setValue", args: ["Month"] },
      { ref: "Previous period", action: "press" },
      { ref: "Next period", action: "press" },
    ],
  })
  expect(result.ok, result.error?.message).toBe(true)
  expect(queries.at(-1)).toEqual({ range: ["2026-11-01", "2026-11-30"], labelIds: ["work"] })
  expect(queries.map((query) => query.range?.[0])).toEqual(["2026-11-09", "2026-11-01", "2026-10-01", "2026-11-01"])

  const back = await agent.act({ steps: [{ ref: "Show all", action: "press" }] })
  expect(back.ok, back.error?.message).toBe(true)
  expect(queries.at(-1)).toEqual({ range: ["2026-11-01", "2026-11-30"], labelIds: [] })
})
