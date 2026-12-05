"use client"

import {
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  DatePicker,
  DatePickerClear,
  DatePickerContent,
  DatePickerInput,
  DatePickerPreset,
  DatePickerTrigger,
} from "@ui-sdk/react/date-picker"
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

function Filters({ labels, range, labelIds, onRangeChange, onLabelIdsChange }: FiltersProps) {
  const [presets, setPresets] = useState<ReturnType<typeof rangePresets>>([])
  const [field, setField] = useState<HTMLElement | null>(null)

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
                The dates sit in their own wrapper, so web.css doesn't tuck the buttons into an
                input as it does for a single date. */}
            <div ref={setField} role="group" aria-labelledby="filter-dates" className="date-range">
              <DatePickerTrigger />
              <span className="date-range-dates">
                <DatePickerInput aria-label="From date" placeholder="From" />
                <span aria-hidden="true" className="date-range-to">
                  →
                </span>
                <DatePickerInput end aria-label="To date" placeholder="To" />
              </span>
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
