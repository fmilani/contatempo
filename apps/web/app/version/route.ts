import { connection } from "next/server"

// The deployment serving the site now. Open tabs ask for it to find out a newer one is out: an old
// tab's JavaScript keeps the id of the deployment it was loaded from. Read on every request, since
// a prerendered copy would only ever say what was live when it was built.
export async function GET() {
  await connection()
  return Response.json(
    { version: process.env.VERCEL_DEPLOYMENT_ID ?? "development" },
    { headers: { "Cache-Control": "no-store" } }
  )
}
