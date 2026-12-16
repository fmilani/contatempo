import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "./supabase/database.types"

export type Label = { id: string; name: string; color: string }

export type Entry = {
  id: string
  description: string
  startedAt: string
  endedAt: string | null
  labelIds: string[]
}

// `from` is inclusive and `to` exclusive, as instants. An entry matches when it has any of `labelIds`.
// `limit` keeps only the newest entries.
export type EntryFilter = { from?: string; to?: string; labelIds: string[]; limit?: number }

// Whether an entry falls in the filter's dates and labels, finished or not.
export function inFilter(entry: Entry, { from, to, labelIds }: EntryFilter) {
  const started = Date.parse(entry.startedAt)
  return (
    (!from || started >= Date.parse(from)) &&
    (!to || started < Date.parse(to)) &&
    (labelIds.length === 0 || entry.labelIds.some((id) => labelIds.includes(id)))
  )
}

// The same rule the server applies in listEntries, so a change can be placed in the list before it answers.
export function matchesFilter(entry: Entry, filter: EntryFilter) {
  return entry.endedAt !== null && inFilter(entry, filter)
}

// The app picks the ids of what it creates, so it can show new things before the server answers.
export type Api = {
  listLabels(): Promise<Label[]>
  // Making a label joins the entries that name it as plain text, `#name`, like those a deleted
  // label left: they get it back, in their text and their labels.
  createLabel(label: Label): Promise<void>
  // A new name, or color. A new name joins the entries that say it as text, as creating does.
  updateLabel(label: Label): Promise<void>
  // Deletes a label. Its entries keep their time, and say `#name` as plain text where it was.
  deleteLabel(id: string): Promise<void>
  getRunning(): Promise<Entry | null>
  listEntries(filter: EntryFilter): Promise<Entry[]>
  startTimer(id: string, at: string): Promise<void>
  stopTimer(at: string): Promise<void>
  setEntryDetails(id: string, description: string, labelIds: string[]): Promise<void>
  saveEntry(entry: Entry, create: boolean): Promise<void>
  deleteEntry(id: string): Promise<void>
}

// The colors a label can have, and that new ones take in turn. The first eight are the ones labels
// had from the start. The other eight were each picked from Tailwind's palette as the one furthest
// from every color before it, as people see color (OKLab), among shades that show as a dot on
// both the light and the dark page, so no two are easily confused.
export const LABEL_COLORS = [
  "#2563eb",
  "#16a34a",
  "#d97706",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#65a30d",
  "#166534",
  "#a78bfa",
  "#8b5a2b",
  "#34d399",
  "#eab308",
  "#38bdf8",
  "#d946ef",
  "#f472b6",
]

const PAGE = 1000
const ENTRY = "id, description, started_at, ended_at, labels:time_entry_labels(label_id)"
const ENTRY_MATCHING = `${ENTRY}, matched:time_entry_labels!inner(label_id)` as const

type Row = {
  id: string
  description: string
  started_at: string
  ended_at: string | null
  labels: { label_id: string }[]
}

const toEntry = (row: Row): Entry => ({
  id: row.id,
  description: row.description,
  startedAt: row.started_at,
  endedAt: row.ended_at,
  labelIds: row.labels.map((label) => label.label_id),
})

export class OfflineError extends Error {}

// supabase-js reports a request that never reached the server with an empty code.
function check<T>({ data, error }: { data: T; error: { message: string; code?: string } | null }) {
  if (error && !error.code) throw new OfflineError(error.message)
  if (error) throw new Error(error.message)
  return data
}

export function createApi(supabase: SupabaseClient<Database>): Api {
  return {
    async listLabels() {
      return check(await supabase.from("labels").select("id, name, color").order("name")) ?? []
    },

    async createLabel({ id, name, color }) {
      check(await supabase.rpc("create_label", { p_id: id, p_name: name, p_color: color }))
    },

    async updateLabel({ id, name, color }) {
      check(await supabase.rpc("update_label", { p_id: id, p_name: name, p_color: color }))
    },

    async deleteLabel(id) {
      check(await supabase.rpc("delete_label", { p_id: id }))
    },

    async getRunning() {
      const row = check(
        await supabase.from("time_entries").select(ENTRY).is("ended_at", null).maybeSingle()
      )
      return row ? toEntry(row) : null
    },

    async listEntries({ from, to, labelIds, limit }) {
      const entries: Entry[] = []
      const page = Math.min(limit ?? PAGE, PAGE)
      for (let offset = 0; ; offset += page) {
        let query =
          labelIds.length > 0
            ? supabase.from("time_entries").select(ENTRY_MATCHING).in("matched.label_id", labelIds)
            : supabase.from("time_entries").select(ENTRY)
        query = query.not("ended_at", "is", null)
        if (from) query = query.gte("started_at", from)
        if (to) query = query.lt("started_at", to)
        const rows =
          check(
            await query
              .order("started_at", { ascending: false })
              .order("id")
              .range(offset, offset + page - 1)
          ) ?? []
        entries.push(...rows.map(toEntry))
        if (rows.length < page || (limit && entries.length >= limit)) return entries
      }
    },

    async startTimer(id, at) {
      check(
        await supabase.rpc("start_timer", {
          p_id: id,
          p_started_at: at,
          p_description: "",
          p_label_ids: [],
        })
      )
    },

    async stopTimer(at) {
      check(await supabase.rpc("stop_timer", { p_ended_at: at }))
    },

    async setEntryDetails(id, description, labelIds) {
      check(
        await supabase.rpc("set_entry_details", {
          p_id: id,
          p_description: description,
          p_label_ids: labelIds,
        })
      )
    },

    async saveEntry(entry, create) {
      check(
        await supabase.rpc("save_entry", {
          p_id: entry.id,
          p_create: create,
          p_description: entry.description,
          p_started_at: entry.startedAt,
          p_ended_at: entry.endedAt ?? undefined,
          p_label_ids: entry.labelIds,
        })
      )
    },

    async deleteEntry(id) {
      check(await supabase.from("time_entries").delete().eq("id", id))
    },
  }
}
