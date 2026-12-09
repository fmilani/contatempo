import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { OverlayHost } from "@ui-sdk/react/overlays"
import type { SupabaseClient } from "@supabase/supabase-js"
import { afterEach, beforeEach, expect, test, vi } from "bun:test"
import { AccountMenu, initials } from "@/components/account-menu"
import { AppPreferences } from "@/components/app-preferences"
import { theme } from "@/components/theme"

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
  theme.set("system")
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
  expect(await screen.findByText("Ada Lovelace")).toBeTruthy()
  expect(screen.getByText("ada@example.com")).toBeTruthy()
  expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeTruthy()
})

test("the theme item switches to the theme the page isn't showing, and the choice is saved", async () => {
  const user = userEvent.setup()
  renderMenu()

  await user.click(await screen.findByRole("button", { name: /^Account/ }))
  await user.click(await screen.findByRole("menuitem", { name: "Dark theme" }))
  expect(document.documentElement.dataset.theme).toBe("inverted")
  expect(localStorage.getItem("contatempo-theme")).toContain("inverted")

  // The menu stays open, now offering light.
  await user.click(await screen.findByRole("menuitem", { name: "Light theme" }))
  expect(document.documentElement.dataset.theme).toBe("system")
})

test("on a dark system it offers light first, and follows the system as it changes", async () => {
  const user = userEvent.setup()
  systemDark = true
  renderMenu()

  await user.click(await screen.findByRole("button", { name: /^Account/ }))
  expect(await screen.findByRole("menuitem", { name: "Light theme" })).toBeTruthy()

  systemDark = false
  act(() => listeners.forEach((listener) => listener()))
  expect(screen.getByRole("menuitem", { name: "Dark theme" })).toBeTruthy()
})

test("Sign out signs out", async () => {
  const user = userEvent.setup()
  const onSignOut = vi.fn(async () => {})
  renderMenu({ onSignOut })

  await user.click(await screen.findByRole("button", { name: /^Account/ }))
  await user.click(await screen.findByRole("menuitem", { name: "Sign out" }))
  await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1))
})

test("signed out, the button is a person icon, and the menu offers signing in", async () => {
  const user = userEvent.setup()
  renderMenu({ signedIn: false, user: null })

  const trigger = screen.getByRole("button", { name: "Account" })
  expect(trigger.querySelector("img")).toBeNull()
  await user.click(trigger)
  const signIn = await screen.findByRole("menuitem", { name: "Sign in to sync" })
  expect(signIn.getAttribute("href")).toBe("/login")
  expect(screen.queryByRole("menuitem", { name: "Sign out" })).toBeNull()
})

test("without a picture, initials stand in", () => {
  expect(initials("Ada Lovelace")).toBe("AL")
  expect(initials("Ada King Lovelace")).toBe("AL")
  expect(initials("ada")).toBe("AD")
  expect(initials("")).toBe("")
})
