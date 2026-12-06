import { spawnSync } from "node:child_process"
import serve from "./serve"

// Runs the integration tests: builds the app against the local Supabase and serves it, runs them
// one file at a time with its address in APP_URL, and stops it, even when they fail. One file at a
// time, since the sign-in test runs the app and both share one database.
const { appUrl, stop } = await serve()
let status = 1
try {
  const files = ["isolation", "server-data", "sign-in"].map((name) => `./integration/${name}.test.ts`)
  const run = spawnSync(
    "bun",
    ["test", "--timeout", "90000", "--max-concurrency", "1", ...files, ...process.argv.slice(2)],
    { stdio: "inherit", env: { ...process.env, APP_URL: appUrl } }
  )
  status = run.status ?? 1
} finally {
  stop()
}
process.exit(status)
