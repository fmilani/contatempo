"use client"

import { useSyncExternalStore } from "react"
import { hasSessionCookie } from "@/lib/session"

const subscribe = () => () => {}

// Whether this browser is signed in, from its session cookie. Null on the server, which can't
// see it on a prerendered page, so nothing that depends on it renders until the browser knows.
export function useSignedIn() {
  return useSyncExternalStore(subscribe, () => hasSessionCookie(document.cookie), () => null)
}
