import { createColorScheme, createLocalStorage } from "@ui-sdk/core"

const KEY = "contatempo-color-scheme"
// The theme used to be kept as "follow the system" or "the opposite of it", under this key.
const OLD_KEY = "contatempo-theme"

// Carries a choice made before Light, Dark and System over to the new key, as the scheme it
// showed then, so nobody's theme changes. Once, in the browser: the old key goes after.
export function migrateTheme() {
  try {
    const old = localStorage.getItem(OLD_KEY)
    if (old === null) return
    if (old === "inverted" && localStorage.getItem(KEY) === null) {
      const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches
      localStorage.setItem(KEY, systemDark ? "light" : "dark")
    }
    localStorage.removeItem(OLD_KEY)
  } catch {
    // Storage blocked: there's nothing to carry over.
  }
}
if (typeof window !== "undefined") migrateTheme()

// Light, Dark, or System, which follows the device. On <html> as data-color-scheme.
export const colorScheme = createColorScheme({
  global: true,
  storage: createLocalStorage(KEY),
})
