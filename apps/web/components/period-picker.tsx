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
import { Button } from "@ui-sdk/react/button"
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
  // A new range, or how to get it from the latest one, so steps run back to back build on each
  // other rather than on this render.
  onRangeChange: (range: DayRange | ((current: DayRange) => DayRange)) => void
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
          onRangeChange((current) =>
            periodRange(value, current[0] <= today && today <= current[1] ? today : current[1])
          )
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
        <Button
          className="period-arrow"
          aria-label="Previous period"
          onClick={() => onRangeChange((current) => shiftRange(current, -1))}
        >
          <ChevronLeftIcon />
        </Button>
        <h2 className="period-title" aria-live="polite">
          {title}
        </h2>
        <Button
          className="period-arrow"
          aria-label="Next period"
          disabled={atLatest}
          onClick={() =>
            onRangeChange((current) => {
              const later = shiftRange(current, 1)
              return later[0] > today ? current : later
            })
          }
        >
          <ChevronRightIcon />
        </Button>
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
