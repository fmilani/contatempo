import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { OverlayHost } from "@ui-sdk/react/overlays"
import type { SupabaseClient } from "@supabase/supabase-js"
import { afterEach, beforeEach, expect, test, vi } from "bun:test"
import { AccountMenu, initials } from "@/components/account-menu"
import { AppPreferences } from "@/components/app-preferences"
import { colorScheme, migrateTheme } from "@/components/theme"

let systemDark = false
const listeners = new Set<() => void>()

beforeEach(() => {
  systemDark = false
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        get matches() {
          return query.includes("dark") && systemDark
        },
        media: query,
        addEventListener: (_: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
      }) as unknown as MediaQueryList
  )
})

afterEach(() => {
  colorScheme.set("system")
  localStorage.clear()
  listeners.clear()
  vi.restoreAllMocks()
})

// A Supabase client whose session is a Google user, or no one.
function fakeSupabase(user: object | null) {
  return {
    auth: { getSession: async () => ({ data: { session: user ? { user } : null }, error: null }) },
  } as unknown as SupabaseClient
}

const google = {
  email: "ada@example.com",
  user_metadata: { full_name: "Ada Lovelace", avatar_url: "https://example.com/ada.png" },
}

function renderMenu({ signedIn = true, user = google as object | null, onSignOut = async () => {} } = {}) {
  return render(
    <AppPreferences>
      <AccountMenu supabase={fakeSupabase(user)} signedIn={signedIn} onSignOut={onSignOut} />
      <OverlayHost />
    </AppPreferences>
  )
}

test("the menu shows who's signed in, with their picture as its button", async () => {
  const user = userEvent.setup()
  renderMenu()

  const trigger = await screen.findByRole("button", { name: "Account: Ada Lovelace" })
  expect(trigger.querySelector("img")?.getAttribute("src")).toBe("https://example.com/ada.png")
  // Google's pictures refuse requests that say which site asked.
  expect(trigger.querySelector("img")?.getAttribute("referrerpolicy")).toBe("no-referrer")

  await user.click(trigger)
  // The panel is named after the account, and described by the email.
  const panel = await screen.findByRole("dialog", { name: "Ada Lovelace" })
  expect(panel.getAttribute("aria-describedby")).toBeTruthy()
  expect(screen.getByText("ada@example.com")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy()
})

test("the theme is Light, Dark or System, System to start, and the choice is saved", async () => {
  const user = userEvent.setup()
  renderMenu()

  await user.click(await screen.findByRole("button", { name: /^Account/ }))
  const group = await screen.findByRole("radiogroup", { name: "Theme" })
  const radios = within(group).getAllByRole("radio")
  expect(radios.map((radio) => radio.textContent)).toEqual(["Light", "Dark", "System"])
  expect(within(group).getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true")

  await user.click(within(group).getByRole("radio", { name: "Dark" }))
  expect(document.documentElement.dataset.colorScheme).toBe("dark")
  expect(localStorage.getItem("contatempo-color-scheme")).toContain("dark")
  // The panel stays open, so the change can be seen and undone.
  expect(within(group).getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")).toBe("true")

  await user.click(within(group).getByRole("radio", { name: "Light" }))
  expect(document.documentElement.dataset.colorScheme).toBe("light")
  await user.click(within(group).getByRole("radio", { name: "System" }))
  expect(document.documentElement.dataset.colorScheme).toBe("system")
})

test("arrow keys move between the themes, choosing as they go", async () => {
  const user = userEvent.setup()
  renderMenu()

  await user.click(await screen.findByRole("button", { name: /^Account/ }))
  const group = await screen.findByRole("radiogroup", { name: "Theme" })
  within(group).getByRole("radio", { name: "System" }).focus()
  await user.keyboard("{ArrowLeft}")
  expect(document.documentElement.dataset.colorScheme).toBe("dark")
  await user.keyboard("{ArrowLeft}")
  expect(document.documentElement.dataset.colorScheme).toBe("light")
})

test("a theme chosen before, as the opposite of the system, carries over as the scheme it showed", () => {
  localStorage.setItem("contatempo-theme", "inverted")
  migrateTheme()
  expect(localStorage.getItem("contatempo-color-scheme")).toBe("dark")
  expect(localStorage.getItem("contatempo-theme")).toBeNull()

  localStorage.clear()
  systemDark = true
  localStorage.setItem("contatempo-theme", "inverted")
  migrateTheme()
  expect(localStorage.getItem("contatempo-color-scheme")).toBe("light")

  // Following the system needs nothing carried over.
  localStorage.clear()
  localStorage.setItem("contatempo-theme", "system")
  migrateTheme()
  expect(localStorage.getItem("contatempo-color-scheme")).toBeNull()
  expect(localStorage.getItem("contatempo-theme")).toBeNull()
})

test("Sign out signs out", async () => {
  const user = userEvent.setup()
  const onSignOut = vi.fn(async () => {})
  renderMenu({ onSignOut })

  await user.click(await screen.findByRole("button", { name: /^Account/ }))
  await user.click(await screen.findByRole("button", { name: "Sign out" }))
  await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1))
})

test("signed out, the button is a person icon, and the menu offers signing in", async () => {
  const user = userEvent.setup()
  renderMenu({ signedIn: false, user: null })

  const trigger = screen.getByRole("button", { name: "Account" })
  expect(trigger.querySelector("img")).toBeNull()
  await user.click(trigger)
  const signIn = await screen.findByRole("link", { name: "Sign in to sync" })
  expect(signIn.getAttribute("href")).toBe("/login")
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull()
  expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeTruthy()
})

test("without a picture, initials stand in", () => {
  expect(initials("Ada Lovelace")).toBe("AL")
  expect(initials("Ada King Lovelace")).toBe("AL")
  expect(initials("ada")).toBe("AD")
  expect(initials("")).toBe("")
})
