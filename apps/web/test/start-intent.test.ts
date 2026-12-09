import { beforeEach, expect, test } from "bun:test"
import { hasSessionCookie } from "@/lib/session"
import { requestStart, takeStartRequest } from "@/lib/start-intent"

beforeEach(() => sessionStorage.clear())

test("a start asked for is taken once, with when it was asked", () => {
  const now = Date.parse("2026-12-05T12:00:00Z")
  requestStart(now)
  expect(takeStartRequest(now + 800)).toBe("2026-12-05T12:00:00.000Z")
  expect(takeStartRequest(now + 900)).toBeNull()
})

test("an old ask, like one left behind when the session had expired, starts nothing", () => {
  const now = Date.parse("2026-12-05T12:00:00Z")
  requestStart(now)
  expect(takeStartRequest(now + 5 * 60_000)).toBeNull()
})

test("nothing asked, nothing started", () => {
  expect(takeStartRequest()).toBeNull()
})

test("the Supabase session cookie, split into chunks or not, counts as signed in", () => {
  expect(hasSessionCookie("tz=UTC; sb-abc123-auth-token=base64-xyz")).toBe(true)
  expect(hasSessionCookie("sb-abc123-auth-token.0=base64-x; sb-abc123-auth-token.1=y")).toBe(true)
  expect(hasSessionCookie("tz=UTC; sb-abc123-auth-token-code-verifier=abc")).toBe(false)
  expect(hasSessionCookie("")).toBe(false)
  // An ended session can leave an empty cookie behind; it isn't a session.
  expect(hasSessionCookie("tz=UTC; sb-abc123-auth-token=")).toBe(false)
  expect(hasSessionCookie("sb-abc123-auth-token=; tz=UTC")).toBe(false)
})
