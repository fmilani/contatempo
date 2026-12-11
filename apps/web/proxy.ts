import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase/env"

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of list) {
          response.cookies.set(name, value, options)
        }
        for (const [key, value] of Object.entries(headers ?? {})) {
          response.headers.set(key, value)
        }
      },
    },
  })

  // Refreshes an expired session, and writes the new cookies through setAll.
  const { data } = await supabase.auth.getClaims()
  const signedIn = Boolean(data?.claims)
  const { pathname } = request.nextUrl

  // The app works without an account, keeping records in the browser, so nothing needs a session.
  // Only the login page sends someone who's signed in on to the timer.
  const redirectTo = signedIn && pathname === "/login" ? "/today" : null
  if (!redirectTo) return response

  const redirect = NextResponse.redirect(new URL(redirectTo, request.url))
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie)
  return redirect
}

// Every page but the home page, which is public and static: `.+` leaves out `/` itself, so it's
// served without waiting on a session check.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).+)"],
}
