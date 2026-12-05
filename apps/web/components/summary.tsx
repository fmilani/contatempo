"use client"

import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible"
import { useState } from "react"
import type { Entry, Label } from "@/lib/api"
import { durationOf, formatDuration } from "@/lib/time"
import { ChevronDownIcon } from "./icons"
import { LabelDot } from "./label-picker"

type Share = { id: string; name: string; color: string | null; total: number }

// One bar split by label, each part as wide as its share of the time listed by label. An entry
// with several labels counts toward each, like in the list, so the parts follow the list's numbers.
function LabelBar({ shares }: { shares: Share[] }) {
  const description = shares.map((share) => `${share.name} ${formatDuration(share.total)}`).join(", ")
  return (
    <div role="img" aria-label={`Time by label: ${description}`} className="label-bar">
      {shares.map((share) => (
        <span
          key={share.id}
          title={`${share.name} · ${formatDuration(share.total)}`}
          className="label-bar-part"
          data-unlabeled={share.color ? undefined : ""}
          style={{ flexGrow: share.total, backgroundColor: share.color ?? undefined }}
        />
      ))}
    </div>
  )
}

// `now` is where a running entry's time ends, so the totals keep counting while it runs.
// The time by label starts collapsed to its bar; the header opens the list.
function Summary({ entries, labels, now }: { entries: Entry[]; labels: Label[]; now?: number }) {
  const [open, setOpen] = useState(false)
  const total = entries.reduce((sum, entry) => sum + durationOf(entry, now), 0)
  const perLabel = labels
    .map((label) => ({
      label,
      total: entries
        .filter((entry) => entry.labelIds.includes(label.id))
        .reduce((sum, entry) => sum + durationOf(entry, now), 0),
    }))
    .filter((row) => row.total > 0)
    .sort((a, b) => b.total - a.total)
  const unlabeled = entries
    .filter((entry) => entry.labelIds.length === 0)
    .reduce((sum, entry) => sum + durationOf(entry, now), 0)
  const shares: Share[] = [
    ...perLabel.map(({ label, total }) => ({ ...label, total })),
    ...(unlabeled > 0 ? [{ id: "none", name: "No label", color: null, total: unlabeled }] : []),
  ]

  const totals = (
    <div>
      <h2 className="text-sm text-(--ui-muted-foreground)">Total tracked</h2>
      <p className="text-3xl font-semibold tabular-nums">{formatDuration(total)}</p>
      <p className="text-sm text-(--ui-muted-foreground)">
        {entries.length} {entries.length === 1 ? "entry" : "entries"}
      </p>
    </div>
  )

  // Time by label only says something once some of it is labelled: a bar and list that are all
  // "No label" would just repeat the total.
  if (perLabel.length === 0) {
    return (
      <section aria-label="Summary" className="card">
        {totals}
      </section>
    )
  }

  return (
    <section aria-label="Summary" className="card summary-card">
      <Collapsible open={open} onOpenChange={setOpen} className="summary-collapsible">
        <div className="summary-head">
          {totals}
          <CollapsibleTrigger className="summary-trigger">
            By label
            <ChevronDownIcon />
          </CollapsibleTrigger>
        </div>
        <LabelBar shares={shares} />
        <CollapsiblePanel className="summary-panel">
          <ul aria-label="Time by label" className="grid gap-x-8 gap-y-1 pt-3 sm:grid-cols-2">
            {perLabel.map(({ label, total }) => (
              <li key={label.id} className="flex items-center gap-2">
                <LabelDot color={label.color} />
                <span className="min-w-0 flex-1 truncate">{label.name}</span>
                <span className="tabular-nums">{formatDuration(total)}</span>
              </li>
            ))}
            {unlabeled > 0 ? (
              <li className="flex items-center gap-2 text-(--ui-muted-foreground)">
                <span className="size-2.5 shrink-0 rounded-full border border-current" />
                <span className="flex-1">No label</span>
                <span className="tabular-nums">{formatDuration(unlabeled)}</span>
              </li>
            ) : null}
          </ul>
          {perLabel.length > 1 ? (
            <p className="mt-2 text-xs text-(--ui-muted-foreground)">
              An entry with several labels counts toward each of them.
            </p>
          ) : null}
        </CollapsiblePanel>
      </Collapsible>
    </section>
  )
}

export { Summary }
