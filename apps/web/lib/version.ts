// The deployment this page's JavaScript came from, baked in when it was built.
export const loadedVersion = process.env.NEXT_PUBLIC_APP_VERSION ?? "development"

// The deployment serving the site now, or null when it can't be told, like offline.
export async function liveVersion(fetcher: typeof fetch = fetch): Promise<string | null> {
  try {
    const response = await fetcher("/version", { cache: "no-store" })
    if (!response.ok) return null
    const { version } = (await response.json()) as { version?: unknown }
    return typeof version === "string" && version ? version : null
  } catch {
    return null
  }
}

// Whether `live` is a newer deployment than the one loaded. Development builds never are: every
// edit would look like one.
export function isNewer(loaded: string, live: string | null) {
  return live !== null && loaded !== "development" && live !== "development" && live !== loaded
}
