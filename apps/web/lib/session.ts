// Whether this browser holds a Supabase session, from the names of its cookies, without asking
// anyone. The proxy refreshes the session on every app request, so a cookie that's there is one
// that works. It decides where the data lives: in the account when signed in, else in this browser.
const SESSION_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/

export function isSessionCookieName(name: string) {
  return SESSION_COOKIE.test(name)
}

export function hasSessionCookie(cookie: string) {
  return cookie
    .split(";")
    .some((part) => isSessionCookieName(part.trim().split("=")[0] ?? ""))
}
