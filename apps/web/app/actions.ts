"use server"

import { revalidatePath } from "next/cache"

// Called once the app's writes reach the database. The History tab is prefetched with its data,
// cached in the browser; this clears it, and Next prefetches it again, so the next visit shows the
// change.
export async function writesSettled() {
  revalidatePath("/history")
}
