import type { Api, Entry, Label } from "./api"
import { labelToken } from "./description"

// What's kept in this browser before signing in, and how to empty it once moved.
export type LocalRecords = {
  exportAll(): Promise<{ labels: Label[]; entries: Entry[] }>
  deleteEntry(id: string): Promise<void>
  clear(): Promise<void>
}

// The server says this when a label or entry with that id is there already: it was moved by an
// earlier try that stopped before this browser forgot it. Only the id counts: a second running
// timer is refused too, by another key, and that must not pass for moved.
const isDuplicate = (cause: unknown) =>
  cause instanceof Error && /duplicate key.*_pkey/i.test(cause.message)

// Moves what was tracked in this browser into the signed-in account, and returns how many entries
// moved. A label with the same name as one in the account becomes that label, so nothing is
// doubled. Each entry is forgotten here once the account has it, so a try that stops halfway goes
// on where it left off the next time. With a timer running in both places, the one started later
// keeps running and the other ends when it started, as pressing Start would have done.
export async function moveToAccount(local: LocalRecords, account: Api): Promise<number> {
  const { labels, entries } = await local.exportAll()
  if (entries.length === 0) {
    if (labels.length > 0) await moveLabels(labels, account)
    await local.clear()
    return 0
  }

  const ids = await moveLabels(labels, account)
  const toAccount = (entry: Entry): Entry => ({
    ...entry,
    description: entry.description.replace(/#<label:([\w-]+)>/g, (token, id: string) =>
      ids.has(id) ? labelToken(ids.get(id)!) : token
    ),
    labelIds: [...new Set(entry.labelIds.flatMap((id) => ids.get(id) ?? []))],
  })

  const save = async (entry: Entry) => {
    try {
      await account.saveEntry(toAccount(entry), true)
    } catch (cause) {
      if (!isDuplicate(cause)) throw cause
    }
    await local.deleteEntry(entry.id)
  }

  const finished = entries.filter((entry) => entry.endedAt !== null)
  for (let index = 0; index < finished.length; index += 5) {
    await Promise.all(finished.slice(index, index + 5).map(save))
  }

  const running = entries.find((entry) => entry.endedAt === null)
  if (running) {
    const theirs = await account.getRunning()
    if (!theirs) await save(running)
    else if (running.startedAt > theirs.startedAt) {
      await account.saveEntry({ ...theirs, endedAt: running.startedAt }, false)
      await save(running)
    } else await save({ ...running, endedAt: theirs.startedAt })
  }

  await local.clear()
  return entries.length
}

// Creates the labels the account doesn't have yet, and says which account label each local one is.
async function moveLabels(labels: Label[], account: Api) {
  const ids = new Map<string, string>()
  const byName = new Map((await account.listLabels()).map((label) => [label.name.toLowerCase(), label]))
  for (const label of labels) {
    const existing = byName.get(label.name.toLowerCase())
    if (existing) {
      ids.set(label.id, existing.id)
      continue
    }
    try {
      await account.createLabel(label)
    } catch (cause) {
      if (!isDuplicate(cause)) throw cause
    }
    byName.set(label.name.toLowerCase(), label)
    ids.set(label.id, label.id)
  }
  return ids
}
