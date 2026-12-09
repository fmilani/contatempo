import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, test, vi } from "bun:test"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createNonce, GoogleSignIn, signInWithGoogleToken } from "@/components/google-sign-in"

function fakeSupabase() {
  const signInWithOAuth = vi.fn(async () => ({ data: {}, error: null }))
  const signInWithIdToken = vi.fn(async () => ({ data: {}, error: null }))
  return {
    client: { auth: { signInWithOAuth, signInWithIdToken } } as unknown as SupabaseClient,
    signInWithOAuth,
    signInWithIdToken,
  }
}

test("until Google's script loads, the plain button signs in by going to Google and back", async () => {
  const user = userEvent.setup()
  const supabase = fakeSupabase()
  render(
    <GoogleSignIn
      supabase={supabase.client}
      redirectTo={() => "http://localhost:3000/auth/callback"}
      onError={() => {}}
      onSignedIn={() => {}}
    />
  )

  await user.click(screen.getByRole("button", { name: "Continue with Google" }))
  expect(supabase.signInWithOAuth).toHaveBeenCalledWith({
    provider: "google",
    options: { redirectTo: "http://localhost:3000/auth/callback" },
  })
})

test("the nonce Google signs is the SHA-256 of the one Supabase gets", async () => {
  const { raw, hashed } = await createNonce()
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw))
  expect(hashed).toBe([...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join(""))
  expect(hashed).toMatch(/^[0-9a-f]{64}$/)
  // A new one each time, so a token is only good for the sign-in that asked for it.
  expect((await createNonce()).raw).not.toBe(raw)
})

test("Google's token goes to Supabase with the raw nonce, and its refusal comes back", async () => {
  const supabase = fakeSupabase()
  expect(await signInWithGoogleToken(supabase.client, "google-id-token", "raw-nonce")).toBeNull()
  expect(supabase.signInWithIdToken).toHaveBeenCalledWith({
    provider: "google",
    token: "google-id-token",
    nonce: "raw-nonce",
  })

  supabase.signInWithIdToken.mockImplementationOnce(async () => ({
    data: {},
    error: { message: "Nonces mismatch" },
  }) as never)
  expect(await signInWithGoogleToken(supabase.client, "t", "n")).toBe("Nonces mismatch")
})
