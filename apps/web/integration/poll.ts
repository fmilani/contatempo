// Asks again until the answer passes `check`, like a person watching for a change: a write the
// app sends in the background, an email arriving. Fails with the last answer once time is up.
export async function poll<T>(read: () => T | Promise<T>, check: (value: T) => boolean, timeoutMs = 10_000) {
  const until = Date.now() + timeoutMs
  let last: T = await read()
  while (!check(last)) {
    if (Date.now() > until) throw new Error(`Still ${JSON.stringify(last)} after ${timeoutMs / 1000}s.`)
    await new Promise((resolve) => setTimeout(resolve, 200))
    last = await read()
  }
  return last
}

// The address of the app the run started, from integration/run.ts.
export function startedAppUrl() {
  const url = process.env.APP_URL
  if (!url) throw new Error("Run these with `bun run test:integration`, which starts the app first.")
  return url
}
