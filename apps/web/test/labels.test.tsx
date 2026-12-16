import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { OverlayHost } from "@ui-sdk/react/overlays"
import { expect, test } from "bun:test"
import { LabelsView } from "@/components/labels-view"
import { TrackerProvider } from "@/components/timer-slot"
import type { Entry, Label } from "@/lib/api"
import { createFakeApi } from "./fake-api"

const work: Label = { id: "work", name: "Work", color: "#2563eb" }
const fix: Label = { id: "fix", name: "fix", color: "#db2777" }
const at = (hour: number) => new Date(Date.UTC(2026, 10, 10, hour)).toISOString()
const entries: Entry[] = [
  { id: "a", description: "Bug #<label:fix> #<label:work>", labelIds: ["fix", "work"], startedAt: at(9), endedAt: at(11) },
  { id: "b", description: "Report #<label:work>", labelIds: ["work"], startedAt: at(12), endedAt: at(13) },
]

async function setup() {
  const fake = createFakeApi({ labels: [work, fix], entries })
  const user = userEvent.setup()
  render(
    <TrackerProvider>
      <LabelsView api={fake.api} />
      <OverlayHost />
    </TrackerProvider>
  )
  await waitFor(() => expect(rows()).toEqual(["Work: 2 entries · 3h 00m", "fix: 1 entry · 2h 00m"]))
  return { ...fake, user }
}

// Each row as its name and what it's on, the most used first.
const rows = () =>
  within(screen.getByRole("list", { name: "Labels" }))
    .queryAllByRole("listitem")
    .map((row) => {
      const name = row.querySelector(".labels-name-button")?.textContent ?? row.querySelector<HTMLInputElement>(".labels-name input")?.value
      return `${name}: ${row.querySelector(".labels-usage")?.textContent}`
    })

test("the labels are listed by time, each with how many entries it's on and their time", async () => {
  await setup()
})

test("a label's name renames it in place, Enter saving, and a name already taken is refused", async () => {
  const { user, labels } = await setup()
  await user.click(screen.getByRole("button", { name: "Rename fix" }))
  const name = screen.getByRole("textbox", { name: "Name of fix" })
  await user.clear(name)
  await user.type(name, "work{Enter}")
  // Named by its message, which the input points to: the run's toasts are alerts too.
  const error = document.getElementById(name.getAttribute("aria-describedby") ?? "")
  expect(error?.getAttribute("role")).toBe("alert")
  expect(error?.textContent).toBe("There's already a label called “Work”.")
  expect(name.getAttribute("aria-invalid")).toBe("true")

  await user.clear(name)
  await user.type(name, "bugs{Enter}")
  await waitFor(() => expect(labels().find((label) => label.id === "fix")?.name).toBe("bugs"))
  expect(screen.getByRole("button", { name: "Rename bugs" })).toBeTruthy()
})

test("a label's dot opens the colors, and one picked recolors it", async () => {
  const { user, labels } = await setup()
  await user.click(screen.getByRole("button", { name: "Color of fix" }))
  const colors = await screen.findByRole("listbox", { name: "Colors" })
  const options = within(colors).getAllByRole("option")
  expect(options).toHaveLength(16)
  await user.click(options[1])
  await waitFor(() => expect(labels().find((label) => label.id === "fix")?.color).toBe("#16a34a"))
})

// Deleting asks first, keeps the entries and their time, and leaves #name where the label was.
// Undo makes it again, with its id, and joins its entries back.
test("deleting a label asks, leaves #name in its entries, and Undo puts it back on them", async () => {
  const { user, labels, entries: stored } = await setup()
  await user.click(screen.getByRole("button", { name: "Delete fix" }))
  const dialog = await screen.findByRole("alertdialog")
  expect(dialog.textContent).toContain("It's on 1 entry, 2h 00m.")
  expect(dialog.textContent).toContain("they'll say #fix as plain text")
  await user.click(within(dialog).getByRole("button", { name: "Delete label" }))

  await waitFor(() => expect(labels().map((label) => label.id)).toEqual(["work"]))
  expect(rows()).toEqual(["Work: 2 entries · 3h 00m"])
  const a = stored().find((entry) => entry.id === "a")!
  expect(a).toMatchObject({ description: "Bug #fix #<label:work>", labelIds: ["work"], endedAt: at(11) })

  await user.click(await screen.findByRole("button", { name: "Undo" }))
  await waitFor(() => expect(labels().map((label) => label.id).sort()).toEqual(["fix", "work"]))
  expect(stored().find((entry) => entry.id === "a")).toMatchObject({
    description: "Bug #<label:fix> #<label:work>",
    labelIds: ["work", "fix"],
  })
  await waitFor(() => expect(rows()).toEqual(["Work: 2 entries · 3h 00m", "fix: 1 entry · 2h 00m"]))
})

test("Cancel keeps the label", async () => {
  const { user, labels } = await setup()
  await user.click(screen.getByRole("button", { name: "Delete fix" }))
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }))
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(labels()).toHaveLength(2)
})
