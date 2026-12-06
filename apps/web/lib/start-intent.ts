// The home page's play button asks the timer page to start a timer once it opens. The ask is kept
// in the tab's sessionStorage rather than the URL, so a reload, a bookmark or a shared link can't
// start one, and it's taken once. An ask left behind, like when the session had expired and the
// app went to the login page instead, is dropped after a short while.
const KEY = "contatempo:start"
const FRESH_MS = 60_000

export function requestStart(now = Date.now()) {
  try {
    sessionStorage.setItem(KEY, String(now))
  } catch {
    // Storage can be off, as in some private modes: the button still opens the timer.
  }
}

// When the play button was pressed, if it asked for a timer in the last minute, so the timer can
// start from the tap rather than from when the page opened.
export function takeStartRequest(now = Date.now()): string | null {
  try {
    const at = Number(sessionStorage.getItem(KEY))
    sessionStorage.removeItem(KEY)
    return at > 0 && now - at >= 0 && now - at < FRESH_MS ? new Date(at).toISOString() : null
  } catch {
    return null
  }
}
