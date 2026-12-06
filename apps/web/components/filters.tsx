"use client"

import {
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  DatePicker,
  DatePickerClear,
  DatePickerContent,
  DatePickerPreset,
  DatePickerTrigger,
} from "@ui-sdk/react/date-picker"
import { DateInput, DateInputSegment } from "@ui-sdk/react/date-input"
import { Suspense, useState } from "react"
import type { Label } from "@/lib/api"
import { rangePresets, type DayRange } from "@/lib/time"
import { ChevronLeftIcon, ChevronRightIcon } from "./icons"
import { LabelPicker } from "./label-picker"

type FiltersProps = {
  labels: Label[]
  range: DayRange | null
  labelIds: string[]
  onRangeChange: (range: DayRange | null) => void
  onLabelIdsChange: (labelIds: string[]) => void
}

const placeholders: Partial<Record<string, string>> = { month: "mm", day: "dd", year: "yyyy" }

// A date typed one part at a time, each empty part showing what goes there, like mm/dd/yyyy in the
// locale's order.
function DateField({
  label,
  value,
  min,
  onValueChange,
}: {
  label: string
  value: string | null
  min?: string
  onValueChange: (value: string | null) => void
}) {
  return (
    <DateInput aria-label={label} value={value} min={min} onValueChange={onValueChange}>
      {({ segments }) =>
        segments.map((segment) =>
          segment.editable ? (
            <DateInputSegment
              key={segment.key}
              segment={segment}
              render={(props) => <input {...props} placeholder={placeholders[segment.type]} />}
            />
          ) : (
            <DateInputSegment key={segment.key} segment={segment} />
          )
        )
      }
    </DateInput>
  )
}

const rangeKey = (range: DayRange | null) => (range ? range.join("/") : "")

function Filters({ labels, range, labelIds, onRangeChange, onLabelIdsChange }: FiltersProps) {
  const [presets, setPresets] = useState<ReturnType<typeof rangePresets>>([])
  const [field, setField] = useState<HTMLElement | null>(null)
  // What's typed in each date, kept apart from the range so a half-typed one stays as typed. They
  // follow the range when it changes from elsewhere: the calendar, a preset, Clear or the URL.
  const [from, setFrom] = useState<string | null>(range?.[0] ?? null)
  const [to, setTo] = useState<string | null>(range?.[1] ?? null)
  const [seen, setSeen] = useState(rangeKey(range))
  if (rangeKey(range) !== seen) {
    setSeen(rangeKey(range))
    setFrom(range?.[0] ?? null)
    setTo(range?.[1] ?? null)
  }

  // The range changes once both dates are whole and in order; emptying either clears it.
  function typed(nextFrom: string | null, nextTo: string | null) {
    setFrom(nextFrom)
    setTo(nextTo)
    const next: DayRange | null =
      nextFrom && nextTo && nextFrom <= nextTo ? [nextFrom, nextTo] : null
    if (next || (range && (!nextFrom || !nextTo))) {
      setSeen(rangeKey(next))
      onRangeChange(next)
    }
  }

  return (
    <section aria-label="Filters" className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
      <div className="flex flex-col gap-1.5">
        <span id="filter-dates" className="text-[length:var(--ui-font-size)] font-medium">
          Dates
        </span>
        {/* The date picker reads today's date as it renders, which can't be prerendered. */}
        <Suspense fallback={<div className="h-8 w-full sm:w-80" />}>
          <DatePicker
            mode="range"
            presentation="auto"
            className="w-full sm:w-80"
            value={range}
            onValueChange={(value) => onRangeChange(value as DayRange | null)}
            onOpenChange={(open) => open && setPresets(rangePresets(new Date()))}
          >
            {/* One box, like the label filter beside it: the calendar button, both dates, and Clear.
                The dates are as wide as their text, so the arrow sits evenly between them. An end
                before the start is marked and not used. */}
            <div ref={setField} role="group" aria-labelledby="filter-dates" className="date-range">
              <DatePickerTrigger />
              <DateField label="From date" value={from} onValueChange={(next) => typed(next, to)} />
              <span aria-hidden="true" className="date-range-to">
                →
              </span>
              <DateField
                label="To date"
                value={to}
                min={from ?? undefined}
                onValueChange={(next) => typed(from, next)}
              />
              <DatePickerClear aria-label="Clear dates" />
            </div>
            <DatePickerContent anchor={field}>
              <CalendarPrevious>
                <ChevronLeftIcon />
              </CalendarPrevious>
              <CalendarHeading />
              <CalendarNext>
                <ChevronRightIcon />
              </CalendarNext>
              <CalendarGrid />
              <div className="flex flex-wrap gap-1.5">
                {presets.map((preset) => (
                  <DatePickerPreset key={preset.label} value={preset.value}>
                    {preset.label}
                  </DatePickerPreset>
                ))}
              </div>
            </DatePickerContent>
          </DatePicker>
        </Suspense>
      </div>
      <LabelPicker
        name="Filter labels"
        placeholder="Any label"
        labels={labels}
        value={labelIds}
        onValueChange={onLabelIdsChange}
      />
    </section>
  )
}

export { Filters }
