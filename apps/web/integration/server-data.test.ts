import { chromium, type Browser, type BrowserContext } from "playwright-core"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { poll, startedAppUrl } from "./poll"
import { admin, deleteUsers, localStack, signedInUser } from "./local"

// The Timer and History pages are read on the server and cached per user in the browser. These
// check what only the real app shows: the server's HTML matches what the browser renders in the
// user's time zone, and a change made in the app reaches the other tab's cached copy.

const appUrl = startedAppUrl()
const executablePath = process.env.CHROMIUM_PATH ?? "/usr/bin/chromium"
const zone = "Asia/Tokyo"
let browser: Browser
const users: string[] = []

beforeAll(async () => {
  browser = await chromium.launch({ executablePath })
})

afterAll(async () => {
  await browser?.close()
  await deleteUsers(users)
})

// A user with entries near midnight UTC, so their days differ between UTC and the zone, signed in
// in a browser set to that zone, with the tz cookie the app writes.
async function signedInBrowser(): Promise<{ context: BrowserContext; id: string }> {
  const user = await signedInUser("server-data")
  users.push(user.id)
  const day = (offset: number, hour: number) => {
    const date = new Date()
    date.setUTCDate(date.getUTCDate() - offset)
    date.setUTCHours(hour, 0, 0, 0)
    return date.toISOString()
  }
  const at = (offset: number, hour: number, minutes: number) =>
    new Date(Date.parse(day(offset, hour)) + minutes * 60_000).toISOString()
  for (const [offset, hour, description] of [[1, 1, "Late night"], [1, 14, "Afternoon"], [2, 23, "Before midnight"]] as const) {
    const { error } = await user.client
      .from("time_entries")
      .insert({ description, started_at: day(offset, hour), ended_at: at(offset, hour, 40) })
    if (error) throw error
  }
  const { data } = await user.client.auth.getSession()
  const context = await browser.newContext({ locale: "en-US", timezoneId: zone })
  const cookieName = `sb-${new URL(localStack().url).hostname.split(".")[0]}-auth-token`
  await context.addCookies([
    { name: cookieName, value: `base64-${Buffer.from(JSON.stringify(data.session)).toString("base64url")}`, url: appUrl },
    { name: "tz", value: encodeURIComponent(zone), url: appUrl },
  ])
  return { context, id: user.id }
}

test.each(["/track", "/history"])("%s renders on the server as the browser shows it, with no hydration error", async (path) => {
  const { context } = await signedInBrowser()
  const page = await context.newPage()
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()))

  const html = await (await context.request.get(appUrl + path)).text()
  const serverDays = [...html.matchAll(/dateTime="(\d{4}-\d{2}-\d{2})"/g)].map((match) => match[1])
  // The entries are in the server's response. History streams them after its fallback in the
  // same response, so the fallback's text is there too; what matters is that the data is.
  expect(serverDays.length).toBeGreaterThan(0)
  expect(html).toContain("Afternoon")

  await page.goto(appUrl + path)
  await page.locator(".entry-row").first().waitFor()
  await page.waitForTimeout(500)
  const browserDays = await page.evaluate(() =>
    [...document.querySelectorAll("time[datetime]")].map((time) => time.getAttribute("datetime"))
  )
  expect(browserDays).toEqual(serverDays)
  expect(errors).toEqual([])
  await context.close()
})

// Next keeps a page you've opened mounted, hidden, while you're on the other tab, so returning to
// it shows its own state and its browser read updates it. Clearing the cache matters for a tab not
// opened yet, whose prefetched copy holds data from before the change: that's this case.
test("a change made on History shows at once on a Track tab not opened yet", async () => {
  const { context, id } = await signedInBrowser()
  const page = await context.newPage()
  const nav = (name: string) => page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name }).click()
  await page.goto(appUrl + "/history")
  await page.getByText("Afternoon").first().waitFor()
  // Let the Track tab's prefetch land, so it's cached with the old description.
  await page.waitForTimeout(1500)

  await page.getByRole("button", { name: /^Change description of Afternoon/ }).click()
  await page.keyboard.type(" edited")
  await page.keyboard.press("Enter")
  await poll(async () => (await admin().from("time_entries").select("description").eq("user_id", id).like("description", "Afternoon%")).data?.[0]?.description, (value) => value === "Afternoon edited")
  await page.waitForTimeout(1000)

  // The Track tab's prefetched copy was cleared once the write landed and fetched again, so it
  // opens with the change; a stale copy would show the old text until the browser's read lands.
  await nav("Track")
  await page.getByRole("heading", { name: "Recent" }).waitFor()
  expect(await page.getByText("Afternoon edited").filter({ visible: true }).count()).toBe(1)
  expect(await page.getByText(/^Afternoon$/).filter({ visible: true }).count()).toBe(0)
  await context.close()
})
