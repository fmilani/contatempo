import { buckets, type Bucket } from "@/lib/period"
import type { DayRange } from "@/lib/time"

// What stands in for the entries and History's summary while they load: faint bars in the boxes
// the real ones take, sized from the loaded page as it usually is, a few entries a day. They're
// laid out with the real parts' own classes, so a change to those sizes changes these too and
// nothing moves when the real ones take their place. Hidden from screen readers, which hear
// "Loading entries…" instead.

// A faint bar in place of a line of text. It holds a line of the text around it, even as a flex
// item, so its box is as tall as the text's would be.
function Bar({ width, className }: { width?: string; className?: string }) {
  return <span className={className ? `skeleton-bar ${className}` : "skeleton-bar"} style={{ width }} />
}

const descriptions = ["55%", "38%", "70%", "45%", "62%"]

// List rows, as the real ones: the times, the description and the duration on one line, on two
// on phones.
function Rows({ count, offset = 0 }: { count: number; offset?: number }) {
  return (
    <ul className="day-entries">
      {Array.from({ length: count }, (_, row) => (
        <li key={row} className="entry-item">
          <div className="entry-row">
            <span className="entry-times text-sm">
              <Bar width="7.5rem" />
            </span>
            <span className="entry-main">
              <Bar width={descriptions[(row + offset) % descriptions.length]} />
            </span>
            <span className="entry-duration text-end">
              <Bar width="2.75rem" />
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}

// Today's entries: a few rows.
function TodaySkeleton() {
  return (
    <div className="skeleton" aria-hidden="true">
      <Rows count={3} />
    </div>
  )
}

// The bars' heights, as shares of the chart's, taken in turn; and three labels, as in the time by
// label.
const heights = [62, 48, 80, 55, 70, 40, 66]
const labels = [
  { name: "6rem", now: 90, before: 70 },
  { name: "4.5rem", now: 55, before: 60 },
  { name: "5rem", now: 30, before: 20 },
]

// The chart's bars for a period: as many as the real chart has, a day's, a week's or a month's
// each, and none yet for those still to come. Without a period, as before the URL is read, a week
// whose last two days are to come.
function skeletonBars(range?: DayRange, today?: string) {
  if (!range) return { kind: "day" as Bucket["kind"], heights: [62, 48, 80, 55, 70, 0, 0] }
  const list = buckets(range)
  return {
    kind: list[0]?.kind ?? "day",
    heights: list.map((bucket, index) => (today && bucket.from > today ? 0 : heights[index % heights.length])),
  }
}

// History below the period: the total and its comparison, the period's chart and its key, the time
// by label, and the entries of two days, three each.
function HistorySkeleton({ range, today }: { range?: DayRange; today?: string }) {
  const bars = skeletonBars(range, today)
  return (
    <div className="skeleton flex flex-col gap-6" aria-hidden="true">
      <div className="history-summary">
        <div className="history-totals">
          <div>
            <p className="history-caption">Tracked</p>
            <p className="history-total">
              <Bar width="5ch" />
            </p>
          </div>
          <p className="history-days">
            <Bar width="3rem" />
            <br />
            <Bar width="5rem" />
          </p>
          <p className="history-change">
            <Bar width="13rem" />
          </p>
        </div>
        <div className="history-chart" data-count={bars.heights.length} data-kind={bars.kind}>
          {bars.heights.map((height, bar) => (
            <span key={bar} className="history-chart-item">
              <span className="history-bar-button">
                <span className="history-bar" style={{ height: `${height}%` }} />
                <span className="history-bar-caption" />
              </span>
            </span>
          ))}
        </div>
        <p className="history-lanes-key">
          {labels.map((label, lane) => (
            <span key={lane}>
              <span className="skeleton-dot" />
              <Bar width={label.name} />
            </span>
          ))}
        </p>
        <div className="history-labels">
          <div className="history-labels-head">
            <p className="history-caption">By label</p>
          </div>
          <div className="history-label-list">
            {labels.map((label, row) => (
              <div key={row} className="history-label">
                <span className="history-label-name">
                  <span className="skeleton-dot" />
                  <Bar width={label.name} />
                </span>
                <span className="history-label-time">
                  <Bar width="3rem" />
                </span>
                <span className="history-label-share">
                  <Bar width="1.75rem" />
                </span>
                <span className="history-label-bars">
                  <span className="history-label-bar" style={{ width: `${label.now}%` }} />
                  <span className="history-label-bar" data-previous="" style={{ width: `${label.before}%` }} />
                </span>
                <span className="history-label-change" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-4">
        {/* As tall as the button beside the real heading, which collapses every day. */}
        <div className="flex h-8 items-center">
          <p className="text-base font-semibold">Entries</p>
        </div>
        <div className="day-timeline">
          {[3, 3].map((rows, day) => (
            <div key={day} className="day-item">
              <span data-slot="timeline-marker" />
              <span data-slot="timeline-connector" />
              <div className="day-collapsible">
                <div className="skeleton-day-title">
                  <Bar className="skeleton-day-name" />
                  <Bar width="2.75rem" />
                </div>
                <Rows count={rows} offset={day * 3} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export { Bar, HistorySkeleton, TodaySkeleton }
