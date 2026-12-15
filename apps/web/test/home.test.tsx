import { render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, mock, test } from "bun:test"

// The browser's Supabase client, with a session of the user each test picks, or none. Sign-outs
// are recorded with what they were asked.
let user: object | null = null
const signOuts: unknown[] = []
mock.module("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: user ? { user } : null }, error: null }),
      signOut: async (options?: unknown) => {
        signOuts.push(options)
        return { error: null }
      },
    },
    rpc: async () => ({ data: 5, error: null }),
  }),
}))

const { HomeAccount, HomeStatus } = await import("@/components/home-account")
const { AppData } = await import("@/components/app-data")

const signIn = () => {
  document.cookie = "sb-test-auth-token=base64-eyJ4IjoxfQ; path=/"
}

afterEach(() => {
  user = null
  signOuts.length = 0
  document.cookie = "sb-test-auth-token=; path=/; max-age=0"
})

test("signed out, the home page says tracking stays in this browser, with a way to sign in", () => {
  render(
    <AppData>
      <HomeAccount />
      <HomeStatus />
    </AppData>
  )
  // The why is in its own span, left out on phones: the line reads whole on wider screens.
  const status = document.querySelector(".home-status")!
  expect(status.textContent).toContain("Not signed in, so it stays in this browser.")
  expect(screen.getByRole("link", { name: "Sign in to sync" }).getAttribute("href")).toBe("/login")
  expect(screen.getByRole("button", { name: "Account" })).toBeTruthy()
})

test("signed in, it says as whom, and the account menu is named for them", async () => {
  user = { email: "ada@example.com", user_metadata: { full_name: "Ada Lovelace" } }
  signIn()
  render(
    <AppData>
      <HomeAccount />
      <HomeStatus />
    </AppData>
  )
  await waitFor(() => expect(screen.getByText("Ada Lovelace")).toBeTruthy())
  expect(screen.getByText(/Signed in as/).textContent).toBe("Signed in as Ada Lovelace · ada@example.com")
  expect(screen.queryByRole("link", { name: "Sign in to sync" })).toBeNull()
  expect(await screen.findByRole("button", { name: "Account: Ada Lovelace" })).toBeTruthy()
})

test("Sign out ends the session on this device only, not every device's", async () => {
  user = { email: "ada@example.com", user_metadata: { full_name: "Ada Lovelace" } }
  signIn()
  const userEvent = (await import("@testing-library/user-event")).default
  const ui = userEvent.setup()
  render(
    <AppData>
      <HomeAccount />
    </AppData>
  )

  await ui.click(await screen.findByRole("button", { name: "Account: Ada Lovelace" }))
  await ui.click(await screen.findByRole("button", { name: "Sign out" }))
  await waitFor(() => expect(signOuts).toEqual([{ scope: "local" }]))
})
