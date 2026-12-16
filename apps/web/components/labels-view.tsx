"use client"

import { confirm } from "@ui-sdk/react/alert-dialog"
import { Button } from "@ui-sdk/react/button"
import {
  ColorPicker,
  ColorPickerSwatch,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from "@ui-sdk/react/color-picker"
import { Input } from "@ui-sdk/react/input"
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover"
import { toast } from "@ui-sdk/react/toast"
import { useState, type KeyboardEvent } from "react"
import { LABEL_COLORS, type Api, type Entry, type Label } from "@/lib/api"
import { durationOf, formatDuration } from "@/lib/time"
import { TrashIcon } from "./icons"
import { useNow } from "./use-now"
import { useTracker } from "./use-tracker"

const LABEL_NAME_LIMIT = 50
const noLabels: string[] = []

// What each label is on: how many entries, and their time, the running one counting up to now.
function usage(labels: Label[], entries: Entry[], now: number) {
  const byLabel = new Map(labels.map((label) => [label.id, { entries: 0, ms: 0 }]))
  for (const entry of entries) {
    for (const id of new Set(entry.labelIds)) {
      const counted = byLabel.get(id)
      if (!counted) continue
      counted.entries += 1
      counted.ms += durationOf(entry, now)
    }
  }
  return byLabel
}

const entriesText = (count: number) => `${count} ${count === 1 ? "entry" : "entries"}`

// The Labels page: every label, the most used first, with what it's on. Its name renames it, its
// dot recolours it, and the bin deletes it, after asking, with an Undo. Entries keep their time
// through a delete, and say `#name` as plain text where the label was, so making it again, or
// Undo, joins them back. Labels are made where they're used: by typing #name in a description.
function LabelsView({ api, onWritesSettled }: { api: Api; onWritesSettled?: () => void }) {
  // Every entry, finished ones from the list and the running one from the store, so the counts
  // follow every change as it's made. Once a change reaches the server, the cached pages, like
  // History's, are cleared, so they show it too.
  const tracker = useTracker(api, { range: null, labelIds: noLabels }, { onWritesSettled })
  const { labels, running } = tracker
  const now = useNow(running !== null)
  const all = tracker.entries ? (running ? [running, ...tracker.entries] : tracker.entries) : null
  const counts = all ? usage(labels, all, now) : null
  const rows = [...labels].sort(
    (a, b) =>
      (counts?.get(b.id)?.ms ?? 0) - (counts?.get(a.id)?.ms ?? 0) || a.name.localeCompare(b.name)
  )

  async function remove(label: Label) {
    const used = counts?.get(label.id) ?? { entries: 0, ms: 0 }
    const yes = await confirm({
      title: `Delete “${label.name}”?`,
      description:
        used.entries > 0
          ? `It's on ${entriesText(used.entries)}, ${formatDuration(used.ms)}. They keep their time, and where the label was they'll say #${label.name} as plain text. Making #${label.name} again puts it back on them.`
          : "It isn't on any entry.",
      confirmLabel: "Delete label",
    })
    if (!yes) return
    tracker.deleteLabel(label.id)
    toast(used.entries > 0 ? `Deleted “${label.name}” from ${entriesText(used.entries)}` : `Deleted “${label.name}”`, {
      action: { label: "Undo", onAction: () => tracker.restoreLabel(label) },
    })
  }

  return (
    <section aria-labelledby="labels-heading" className="flex flex-col gap-4">
      <LabelsHeading />
      {tracker.entries === null ? (
        <p role="status" className="text-(--ui-muted-foreground)">
          Loading labels…
        </p>
      ) : labels.length === 0 && tracker.runningKnown ? (
        <p className="text-(--ui-muted-foreground)">No labels yet.</p>
      ) : (
        <ul aria-label="Labels" className="labels-list">
          {rows.map((label) => (
            <LabelRow
              key={label.id}
              label={label}
              used={counts?.get(label.id) ?? null}
              onUpdate={tracker.updateLabel}
              onDelete={() => void remove(label)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

// The page's name, and where labels come from.
function LabelsHeading() {
  return (
    <div>
      <h1 id="labels-heading" className="text-lg font-semibold">
        Labels
      </h1>
      <p className="text-sm text-(--ui-muted-foreground)">Add one by typing #name in a description.</p>
    </div>
  )
}

// A label's row: its color, which opens the sixteen colors; its name, which edits in place, Enter
// saving and Escape putting it back; what it's on; and the bin.
function LabelRow({
  label,
  used,
  onUpdate,
  onDelete,
}: {
  label: Label
  used: { entries: number; ms: number } | null
  onUpdate: (label: Label) => string | null
  onDelete: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(label.name)
  const [error, setError] = useState<string | null>(null)

  function save() {
    const name = draft.trim()
    if (name === label.name) return close()
    if (!name) return setError("A label needs a name.")
    if (name.length > LABEL_NAME_LIMIT) return setError(`Up to ${LABEL_NAME_LIMIT} characters.`)
    const refused = onUpdate({ ...label, name })
    if (refused) return setError(refused)
    close()
  }
  function close() {
    setEditing(false)
    setError(null)
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault()
      save()
    } else if (event.key === "Escape") {
      event.preventDefault()
      setDraft(label.name)
      close()
    }
  }

  return (
    <li className="labels-row" data-editing={editing ? "" : undefined}>
      <ColorPicker
        aria-label={`Color of ${label.name}`}
        space="srgb"
        format="hex"
        value={label.color}
        onValueCommit={(color) => {
          if (color !== label.color) onUpdate({ ...label, color })
        }}
      >
        <Popover>
          <PopoverTrigger className="labels-swatch" aria-label={`Color of ${label.name}`} title="Change color">
            <ColorPickerSwatch />
          </PopoverTrigger>
          <PopoverContent align="start" sideOffset={6} className="labels-colors">
            <ColorPickerSwatches aria-label="Colors">
              {LABEL_COLORS.map((color) => (
                <ColorPickerSwatchItem key={color} value={color} />
              ))}
            </ColorPickerSwatches>
          </PopoverContent>
        </Popover>
      </ColorPicker>
      <div className="labels-name">
        {editing ? (
          <Input
            aria-label={`Name of ${label.name}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `label-error-${label.id}` : undefined}
            value={draft}
            maxLength={LABEL_NAME_LIMIT}
            autoFocus
            onValueChange={(value) => {
              setDraft(value)
              setError(null)
            }}
            onKeyDown={onKeyDown}
            onBlur={save}
          />
        ) : (
          <button
            type="button"
            className="labels-name-button"
            aria-label={`Rename ${label.name}`}
            title="Rename"
            onClick={() => {
              setDraft(label.name)
              setEditing(true)
            }}
          >
            {label.name}
          </button>
        )}
        <small className="labels-usage">
          {used ? (used.entries > 0 ? `${entriesText(used.entries)} · ${formatDuration(used.ms)}` : "Not on any entry") : "\u00a0"}
        </small>
        {error ? (
          <p id={`label-error-${label.id}`} role="alert" className="labels-error">
            {error}
          </p>
        ) : null}
      </div>
      <Button className="labels-delete" aria-label={`Delete ${label.name}`} title="Delete" onClick={onDelete}>
        <TrashIcon />
      </Button>
    </li>
  )
}

export { LabelsHeading, LabelsView }
