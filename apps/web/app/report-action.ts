"use server"

import { Resend } from "resend"
import { createApi, inFilter } from "@/lib/api"
import { parseHistoryQuery } from "@/lib/history-query"
import { buildReport } from "@/lib/report"
import { createClient } from "@/lib/supabase/server"
import { isTimeZone, rangeToInstantsIn } from "@/lib/time"

// How many reports a user can email a month, for the message: the database enforces it. Not
// exported, since a "use server" file may only export async functions.
const REPORTS_PER_MONTH = 5

// `left` is how many sends this month are left after this one, when the count is known.
export type ReportResult =
  | { ok: true; to: string; left: number | null }
  | { ok: false; error: string; limitReached?: boolean }

// Emails the signed-in user the History they're looking at: `query` is the page's filters, as in
// its URL. The entries are read here, as that user, so the report holds only their own, and it
// only ever goes to their own address. `timeZone` and `locale` are the browser's, so the days and
// times read as they do on the page.
export async function emailHistoryReport(
  query: string,
  timeZone: string,
  locale: string
): Promise<ReportResult> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  const to = data.user?.email
  if (!to) return { ok: false, error: "Sign in again to email a report." }

  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.REPORT_EMAIL_FROM
  if (!apiKey || !from) return { ok: false, error: "Emailing reports isn't set up yet." }

  const zone = isTimeZone(timeZone) ? timeZone : "UTC"
  const lang = safeLocale(locale)
  const { range, labelIds } = parseHistoryQuery(new URLSearchParams(query))
  const instants = range ? rangeToInstantsIn(range, zone) : {}
  const api = createApi(supabase)

  // One of this month's sends, claimed before anything is read or sent, so two presses at once
  // can't both slip past the limit. Given back below if the email doesn't go out.
  const claim = await supabase.rpc("claim_report_send")
  if (claim.error) return { ok: false, error: "Couldn't send the report. Try again in a moment." }
  if (claim.data === null) {
    return {
      ok: false,
      limitReached: true,
      error: `You've emailed ${REPORTS_PER_MONTH} reports this month, the most there can be. You can send more next month.`,
    }
  }
  const release = () => supabase.rpc("release_report_send", { p_id: claim.data as string })

  let report
  try {
    const [labels, entries, running] = await Promise.all([
      api.listLabels(),
      api.listEntries({ ...instants, labelIds }),
      api.getRunning(),
    ])
    // The running timer is in the list on the page when it matches the filters, so it is here too.
    const live = running && inFilter(running, { ...instants, labelIds }) ? running : null
    report = buildReport({
      entries: live ? [live, ...entries] : entries,
      labels,
      range,
      labelIds,
      timeZone: zone,
      locale: lang,
      now: Date.now(),
    })
  } catch {
    await release()
    return { ok: false, error: "Couldn't read your entries. Try again." }
  }

  const { error } = await new Resend(apiKey).emails.send({
    from,
    to,
    subject: report.subject,
    html: report.html,
    text: report.text,
  })
  if (error) {
    console.error("Resend refused the report", error.name, error.message)
    await release()
    return { ok: false, error: "Couldn't send the email. Try again in a moment." }
  }
  const left = await supabase.rpc("report_sends_left")
  return { ok: true, to, left: left.error ? null : left.data }
}

function safeLocale(locale: string) {
  try {
    return Intl.getCanonicalLocales(locale)[0] ?? "en-US"
  } catch {
    return "en-US"
  }
}
