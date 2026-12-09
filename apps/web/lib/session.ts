// Whether this browser holds a Supabase session, from the names of its cookies, without asking
// anyone. The proxy refreshes the session on every app request, so a cookie that's there is one
// that works. It decides where the data lives: in the account when signed in, else in this browser.
const SESSION_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/

// A session cookie with nothing in it doesn't count: an ended session can leave one behind, and
// reading as signed in with it fails.
export function isSessionCookie({ name, value }: { name: string; value: string }) {
  return SESSION_COOKIE.test(name) && value.length > 0
}

export function hasSessionCookie(cookie: string) {
  return cookie.split(";").some((part) => {
    const [name = "", ...rest] = part.trim().split("=")
    return isSessionCookie({ name, value: rest.join("=") })
  })
}
