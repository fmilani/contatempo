import type { Metadata } from "next"
import { LabelsRoute } from "@/components/labels-route"

export const metadata: Metadata = { title: "Labels" }

// Every label, with what it's on, to rename, recolor or delete. The entries are read in the
// browser, from the account or from this browser's own records.
export default function LabelsPage() {
  return <LabelsRoute />
}
