"use client"

import type { SupabaseClient } from "@supabase/supabase-js"
import { Button } from "@ui-sdk/react/button"
import { usePreference } from "@ui-sdk/react/preferences"
import Script from "next/script"
import { useEffect, useRef, useState } from "react"
import { colorScheme } from "./theme"

// The Google client that signs in with its own button, set in Google Cloud. Not a secret: Google
// shows it to anyone who signs in.
const GOOGLE_CLIENT_ID = "821383446839-te9d9oj22b7gj9u18kjf2rn9fsc1b3dv.apps.googleusercontent.com"

type CredentialResponse = { credential: string }
type GoogleIdentity = {
  accounts: {
    id: {
      initialize(config: {
        client_id: string
        callback: (response: CredentialResponse) => void
        nonce: string
        use_fedcm_for_button: boolean
        itp_support: boolean
        context: "signin"
      }): void
      renderButton(
        parent: HTMLElement,
        options: {
          type: "standard"
          theme: "outline" | "filled_black"
          size: "large"
          text: "continue_with"
          shape: "pill"
          logo_alignment: "center"
          width: number
        }
      ): void
    }
  }
}

declare global {
  interface Window {
    google?: GoogleIdentity
  }
}

// A random nonce, and its SHA-256 in hex: Google signs the hash into its token, Supabase checks
// the raw value against it, so a token can only be used by the sign-in that asked for it.
async function createNonce() {
  const raw = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw))
  const hashed = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")
  return { raw, hashed }
}

// Hands Google's token to Supabase, which checks it and the nonce, and signs in. The error, if any.
async function signInWithGoogleToken(supabase: SupabaseClient, credential: string, rawNonce: string) {
  const { error } = await supabase.auth.signInWithIdToken({
    provider: "google",
    token: credential,
    nonce: rawNonce,
  })
  return error?.message ?? null
}

// Sign in with Google's own button, in a small window over this page. Google hands back a token
// that Supabase checks, so nothing goes through Supabase's address and Google names this site.
// Until Google's script loads, or if it never does, the plain button signs in the old way, by
// going to Google's page and back.
function GoogleSignIn({
  supabase,
  onSignedIn,
  onError,
  redirectTo,
}: {
  supabase: SupabaseClient
  onSignedIn: () => void
  onError: (message: string) => void
  redirectTo: () => string
}) {
  const slot = useRef<HTMLDivElement>(null)
  const nonce = useRef<Promise<{ raw: string; hashed: string }> | null>(null)
  const [scriptReady, setScriptReady] = useState(false)
  const [rendered, setRendered] = useState(false)
  // The scheme showing: Google draws the button once, so it's drawn again when this changes.
  const { resolved: resolvedScheme } = usePreference(colorScheme)

  useEffect(() => {
    const google = window.google
    if (!scriptReady || !google || !slot.current) return
    let gone = false
    const target = slot.current
    nonce.current = createNonce()
    void nonce.current.then(({ raw, hashed }) => {
      if (gone) return
      google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        nonce: hashed,
        use_fedcm_for_button: true,
        itp_support: true,
        context: "signin",
        callback: async ({ credential }) => {
          const error = await signInWithGoogleToken(supabase, credential, raw)
          if (error) onError(error)
          else onSignedIn()
        },
      })
      // Until the scheme is known, a moment after the page loads, the device's says.
      const dark =
        resolvedScheme === "unknown"
          ? matchMedia("(prefers-color-scheme: dark)").matches
          : resolvedScheme === "dark"
      google.accounts.id.renderButton(target, {
        type: "standard",
        theme: dark ? "filled_black" : "outline",
        size: "large",
        text: "continue_with",
        shape: "pill",
        logo_alignment: "center",
        // As wide as the email button above it. Measured on the wrapper: the slot is still hidden.
        width: Math.min(400, Math.round(target.parentElement!.getBoundingClientRect().width)),
      })
      setRendered(true)
    })
    return () => {
      gone = true
    }
  }, [scriptReady, supabase, onSignedIn, onError, resolvedScheme])

  async function redirectSignIn() {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: redirectTo() },
    })
    if (error) onError(error.message)
  }

  return (
    <>
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
      />
      <div className="google-sign-in">
        <div ref={slot} className="google-sign-in-button" hidden={!rendered} />
        {rendered ? null : <Button onClick={redirectSignIn}>Continue with Google</Button>}
      </div>
    </>
  )
}

export { createNonce, GoogleSignIn, signInWithGoogleToken }
