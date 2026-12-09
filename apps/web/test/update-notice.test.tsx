import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { OverlayHost } from "@ui-sdk/react/overlays"
import { toast } from "@ui-sdk/react/toast"
import { afterEach, expect, test, vi } from "bun:test"
import { UpdateNotice } from "@/components/update-notice"
import { isNewer, liveVersion } from "@/lib/version"

const notice = "A new version of contatempo is available"
// Toasts live in one shared toaster, which outlives a test's render.
const shownToasts = () => document.querySelectorAll('[data-slot="toast"]:not([data-ending-style])').length

afterEach(() => {
  toast.dismiss()
  sessionStorage.clear()
})

test("a different deployment is newer; the same one, an unknown one or development isn't", () => {
  expect(isNewer("dpl_a", "dpl_b")).toBe(true)
  expect(isNewer("dpl_a", "dpl_a")).toBe(false)
  expect(isNewer("dpl_a", null)).toBe(false)
  expect(isNewer("development", "dpl_b")).toBe(false)
  expect(isNewer("dpl_a", "development")).toBe(false)
})

test("the live version is read from /version, and is unknown when that fails", async () => {
  const ok = vi.fn(async () => Response.json({ version: "dpl_b" }))
  expect(await liveVersion(ok as unknown as typeof fetch)).toBe("dpl_b")
  expect(ok).toHaveBeenCalledWith("/version", { cache: "no-store" })

  expect(await liveVersion((async () => new Response("", { status: 500 })) as unknown as typeof fetch)).toBeNull()
  expect(await liveVersion((async () => { throw new TypeError("offline") }) as unknown as typeof fetch)).toBeNull()
  expect(await liveVersion((async () => Response.json({})) as unknown as typeof fetch)).toBeNull()
})

test("a newer deployment shows a notice, and Reload reloads", async () => {
  const user = userEvent.setup()
  const reload = vi.fn()
  render(
    <>
      <UpdateNotice loaded="dpl_a" check={async () => "dpl_b"} reload={reload} firstCheckAfter={0} />
      <OverlayHost />
    </>
  )

  await waitFor(() => expect(screen.getAllByText(notice).length).toBeGreaterThan(0))
  await user.click(screen.getAllByRole("button", { name: "Reload" })[0])
  expect(reload).toHaveBeenCalledTimes(1)
})

test("the same deployment shows nothing", async () => {
  const check = vi.fn(async () => "dpl_a")
  render(
    <>
      <UpdateNotice loaded="dpl_a" check={check} firstCheckAfter={0} />
      <OverlayHost />
    </>
  )
  await waitFor(() => expect(check).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(shownToasts()).toBe(0)
})

test("coming back to the page checks again, and a version is announced once", async () => {
  let live = "dpl_a"
  const check = vi.fn(async () => live)
  render(
    <>
      <UpdateNotice loaded="dpl_a" check={check} firstCheckAfter={60_000} />
      <OverlayHost />
    </>
  )

  live = "dpl_b"
  document.dispatchEvent(new Event("visibilitychange"))
  await waitFor(() => expect(screen.getAllByText(notice).length).toBeGreaterThan(0))

  // Later dismissed; the same version isn't announced again on the next check.
  await userEvent.setup().click(screen.getAllByRole("button", { name: "Later" })[0])
  await waitFor(() => expect(shownToasts()).toBe(0))
  document.dispatchEvent(new Event("visibilitychange"))
  await waitFor(() => expect(check).toHaveBeenCalledTimes(2))
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(shownToasts()).toBe(0)
})

// A deploy that reuses a cached build, or a CDN that serves the old pages a little longer, can leave
// a reloaded page still on the old version. Reloading again wouldn't help, so the same version
// isn't announced again in that tab.
test("after Reload, a version the page still isn't on isn't announced again", async () => {
  const user = userEvent.setup()
  const first = render(
    <>
      <UpdateNotice loaded="dpl_a" check={async () => "dpl_b"} reload={() => {}} firstCheckAfter={0} />
      <OverlayHost />
    </>
  )
  await waitFor(() => expect(screen.getAllByText(notice).length).toBeGreaterThan(0))
  await user.click(screen.getAllByRole("button", { name: "Reload" })[0])
  first.unmount()
  toast.dismiss()

  // The "reloaded" page, still built from dpl_a.
  const check = vi.fn(async () => "dpl_b")
  render(
    <>
      <UpdateNotice loaded="dpl_a" check={check} firstCheckAfter={0} />
      <OverlayHost />
    </>
  )
  await waitFor(() => expect(check).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(shownToasts()).toBe(0)
})

test("a version after the one reloaded for is announced", async () => {
  sessionStorage.setItem("contatempo:reloaded-for", "dpl_b")
  render(
    <>
      <UpdateNotice loaded="dpl_a" check={async () => "dpl_c"} firstCheckAfter={0} />
      <OverlayHost />
    </>
  )
  await waitFor(() => expect(screen.getAllByText(notice).length).toBeGreaterThan(0))
})

