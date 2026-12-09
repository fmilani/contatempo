import { connection } from "next/server"
import { loadedVersion } from "@/lib/version"

// The version serving the site now: the one baked into this build, the same value the pages'
// JavaScript carries. Not the deployment's own id, which differs whenever a deploy reuses a cached
// build, like one that only changed the database: then every reload would still look out of date.
// Read on every request, since a prerendered copy would say what was live when it was built.
export async function GET() {
  await connection()
  return Response.json({ version: loadedVersion }, { headers: { "Cache-Control": "no-store" } })
}
