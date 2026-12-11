import type { SupabaseClient } from "@supabase/supabase-js"

// Ends the session on this device only. Supabase's signOut() defaults to "global", which ends
// every session of the account, on every device: signing out on a phone signed out the laptop too.
export async function signOutHere(supabase: SupabaseClient) {
  await supabase.auth.signOut({ scope: "local" })
}
