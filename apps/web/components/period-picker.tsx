"use client"

import {
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  DatePicker,
  DatePickerContent,
  DatePickerTrigger,
} from "@ui-sdk/react/date-picker"
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control"
import { periodOf, periodRange, periodTitle, shiftRange, type Period } from "@/lib/period"
import type { DayRange } from "@/lib/time"
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from "./icons"

type Props = {
  range: DayRange
  today: string
  onRangeChange: (range: DayRange) => void
}

const periods: { value: Period; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
]

// Which period the History page shows: Week, Month or Year, stepped back and forth with the arrows,
// or any span of days picked on the calendar. A span checks none of the three; picking one of them
// then goes to the week, month or year the span ends in.
function PeriodPicker({ range, today, onRangeChange }: Props) {
  const period = periodOf(range)
  const title = periodTitle(range, today)
  const next = shiftRange(range, 1)
  // Nothing tracked yet lies ahead: the arrow stops at the period holding today.
  const atLatest = next[0] > today

  return (
    <div className="period-picker">
      <SegmentedControl<Period>
        aria-label="Period"
        className="period-kind"
        value={period}
        onValueChange={(value) => {
          if (!value) return
          // Today's week, month or year when today is in view; otherwise the one the view ends in.
          const anchor = range[0] <= today && today <= range[1] ? today : range[1]
          onRangeChange(periodRange(value, anchor))
        }}
      >
        <SegmentedControlIndicator />
        {periods.map(({ value, label }) => (
          <SegmentedControlItem key={value} value={value}>
            {label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <div className="period-step">
        <button
          type="button"
          className="period-arrow"
          aria-label="Previous period"
          onClick={() => onRangeChange(shiftRange(range, -1))}
        >
          <ChevronLeftIcon />
        </button>
        <h2 className="period-title" aria-live="polite">
          {title}
        </h2>
        <button
          type="button"
          className="period-arrow"
          aria-label="Next period"
          disabled={atLatest}
          onClick={() => onRangeChange(next)}
        >
          <ChevronRightIcon />
        </button>
        <DatePicker
          mode="range"
          presentation="auto"
          value={range}
          today={today}
          onValueChange={(value) => {
            if (value) onRangeChange(value as DayRange)
          }}
        >
          <DatePickerTrigger className="period-arrow" aria-label="Pick dates">
            <CalendarIcon />
          </DatePickerTrigger>
          <DatePickerContent align="end">
            <CalendarPrevious>
              <ChevronLeftIcon />
            </CalendarPrevious>
            <CalendarHeading />
            <CalendarNext>
              <ChevronRightIcon />
            </CalendarNext>
            <CalendarGrid />
          </DatePickerContent>
        </DatePicker>
      </div>
    </div>
  )
}

export { PeriodPicker }
