import type { Api, Entry, Label } from "./api"
import { DESCRIPTION_LIMIT, joinLabelText, unlinkLabel } from "./description"

// The same Api the server gives signed-in users, kept in this browser's IndexedDB, for people who
// haven't signed in. It follows the server's rules, so the app can't tell the two apart: one
// running timer, finished entries only in lists, newest first, and labels that must exist.
const DB_NAME = "contatempo"
const VERSION = 1

type Stores = "labels" | "entries"

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore("labels", { keyPath: "id" })
      const entries = db.createObjectStore("entries", { keyPath: "id" })
      entries.createIndex("startedAt", "startedAt")
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    // Another tab holds an older version open: it closes on versionchange below.
    request.onblocked = () => reject(new Error("Close other contatempo tabs and try again."))
  })
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error("The change was undone."))
  })

const result = <T,>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const byNewest = (a: Entry, b: Entry) =>
  b.startedAt.localeCompare(a.startedAt) || a.id.localeCompare(b.id)

export function createLocalApi(): Api & {
  // Everything stored here, for moving it to an account.
  exportAll(): Promise<{ labels: Label[]; entries: Entry[] }>
  // Empties it, once its records live in an account.
  clear(): Promise<void>
} {
  let db: Promise<IDBDatabase> | null = null
  const connect = () => {
    db ??= open().then((opened) => {
      // A newer version of the app opened the database in another tab: let it upgrade.
      opened.onversionchange = () => {
        opened.close()
        db = null
      }
      return opened
    })
    return db
  }

  async function read<T>(stores: Stores[], run: (tx: IDBTransaction) => Promise<T>) {
    const tx = (await connect()).transaction(stores, "readonly")
    return run(tx)
  }

  // A write runs in one transaction, so a refused change leaves nothing half done.
  async function write(stores: Stores[], run: (tx: IDBTransaction) => Promise<void> | void) {
    const tx = (await connect()).transaction(stores, "readwrite")
    const finished = done(tx)
    try {
      await run(tx)
    } catch (cause) {
      tx.abort()
      await finished.catch(() => {})
      throw cause
    }
    await finished
  }

  const allEntries = (tx: IDBTransaction) => result(tx.objectStore("entries").getAll() as IDBRequest<Entry[]>)
  const allLabels = (tx: IDBTransaction) => result(tx.objectStore("labels").getAll() as IDBRequest<Label[]>)

  async function checkLabels(tx: IDBTransaction, ids: string[]) {
    const known = new Set((await allLabels(tx)).map((label) => label.id))
    if (!ids.every((id) => known.has(id))) throw new Error("That label no longer exists.")
  }

  // Joins the entries that say the label's name as text to it, as the server does: only those
  // whose text still fits.
  async function joinText(tx: IDBTransaction, label: Label) {
    const store = tx.objectStore("entries")
    for (const entry of await allEntries(tx)) {
      const description = joinLabelText(entry.description, label)
      if (description === null || description.length > DESCRIPTION_LIMIT) continue
      store.put({ ...entry, description, labelIds: [...new Set([...entry.labelIds, label.id])] })
    }
  }

  // Ends the running timer at `at`, never before it started, like the server does.
  async function stopRunning(tx: IDBTransaction, at: string) {
    const store = tx.objectStore("entries")
    for (const entry of await allEntries(tx)) {
      if (entry.endedAt !== null) continue
      const endedAt = at < entry.startedAt ? entry.startedAt : at
      store.put({ ...entry, endedAt })
    }
  }

  return {
    async listLabels() {
      const labels = await read(["labels"], allLabels)
      return labels.sort((a, b) => a.name.localeCompare(b.name))
    },

    async createLabel(label) {
      await write(["labels", "entries"], async (tx) => {
        const labels = await allLabels(tx)
        if (labels.some((other) => other.name.toLowerCase() === label.name.toLowerCase())) {
          throw new Error(`There's already a label named ${label.name}.`)
        }
        tx.objectStore("labels").add(label)
        await joinText(tx, label)
      })
    },

    async updateLabel(label) {
      await write(["labels", "entries"], async (tx) => {
        const labels = await allLabels(tx)
        const old = labels.find((other) => other.id === label.id)
        if (!old) throw new Error("That label no longer exists.")
        if (labels.some((other) => other.id !== label.id && other.name.toLowerCase() === label.name.toLowerCase())) {
          throw new Error(`There's already a label named ${label.name}.`)
        }
        tx.objectStore("labels").put({ id: label.id, name: label.name, color: label.color })
        if (old.name.toLowerCase() !== label.name.toLowerCase()) await joinText(tx, label)
      })
    },

    async deleteLabel(id) {
      await write(["labels", "entries"], async (tx) => {
        const label = (await allLabels(tx)).find((other) => other.id === id)
        if (!label) return
        const store = tx.objectStore("entries")
        for (const entry of await allEntries(tx)) {
          if (!entry.labelIds.includes(id) && !entry.description.includes(`#<label:${id}>`)) continue
          store.put({
            ...entry,
            description: unlinkLabel(entry.description, label),
            labelIds: entry.labelIds.filter((other) => other !== id),
          })
        }
        tx.objectStore("labels").delete(id)
      })
    },

    async getRunning() {
      const entries = await read(["entries"], allEntries)
      return entries.find((entry) => entry.endedAt === null) ?? null
    },

    async listEntries({ from, to, labelIds, limit }) {
      const entries = await read(["entries"], allEntries)
      const matching = entries
        .filter((entry) => entry.endedAt !== null)
        .filter((entry) => !from || Date.parse(entry.startedAt) >= Date.parse(from))
        .filter((entry) => !to || Date.parse(entry.startedAt) < Date.parse(to))
        .filter((entry) => labelIds.length === 0 || entry.labelIds.some((id) => labelIds.includes(id)))
        .sort(byNewest)
      return limit ? matching.slice(0, limit) : matching
    },

    async startTimer(id, at) {
      await write(["entries"], async (tx) => {
        await stopRunning(tx, at)
        tx.objectStore("entries").add({ id, description: "", labelIds: [], startedAt: at, endedAt: null })
      })
    },

    async stopTimer(at) {
      await write(["entries"], (tx) => stopRunning(tx, at))
    },

    async setEntryDetails(id, description, labelIds) {
      await write(["entries", "labels"], async (tx) => {
        const store = tx.objectStore("entries")
        const entry = (await result(store.get(id))) as Entry | undefined
        if (!entry) throw new Error("That entry no longer exists.")
        await checkLabels(tx, labelIds)
        store.put({ ...entry, description, labelIds })
      })
    },

    async saveEntry(entry, create) {
      await write(["entries", "labels"], async (tx) => {
        const store = tx.objectStore("entries")
        const existing = (await result(store.get(entry.id))) as Entry | undefined
        if (create && existing) throw new Error("That entry already exists.")
        if (!create && !existing) throw new Error("That entry no longer exists.")
        if (entry.endedAt && entry.endedAt < entry.startedAt) {
          throw new Error("An entry can't end before it starts.")
        }
        await checkLabels(tx, entry.labelIds)
        // One running timer, as on the server: saving a running entry stops any other.
        if (entry.endedAt === null) {
          for (const other of await allEntries(tx)) {
            if (other.id !== entry.id && other.endedAt === null) {
              store.put({ ...other, endedAt: entry.startedAt < other.startedAt ? other.startedAt : entry.startedAt })
            }
          }
        }
        store.put({
          id: entry.id,
          description: entry.description,
          labelIds: [...entry.labelIds],
          startedAt: entry.startedAt,
          endedAt: entry.endedAt,
        })
      })
    },

    async deleteEntry(id) {
      await write(["entries"], (tx) => {
        tx.objectStore("entries").delete(id)
      })
    },

    async exportAll() {
      const [labels, entries] = await read(["labels", "entries"], (tx) =>
        Promise.all([allLabels(tx), allEntries(tx)])
      )
      return { labels, entries }
    },

    async clear() {
      await write(["labels", "entries"], (tx) => {
        tx.objectStore("labels").clear()
        tx.objectStore("entries").clear()
      })
    },
  }
}
