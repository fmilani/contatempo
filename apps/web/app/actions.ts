"use server"

import { revalidatePath } from "next/cache"

// Called once the app's writes reach the database. Both tabs are prefetched with their data,
// cached in the browser; this clears them, and Next prefetches them again, so the next visit
// shows the change. Either call alone clears the browser's whole router cache today (see the
// revalidatePath docs); both are named so the intent survives if Next narrows that.
export async function writesSettled() {
  revalidatePath("/history")
  revalidatePath("/today")
}
