import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { CircleDashed, ClipboardCopy, ExternalLink, LoaderCircle, Printer, RefreshCw } from 'lucide-react'
import { api, documentPageUrl, errorMessage, type Summary, type SummaryView } from '../api/client'
import { useAuth } from '../auth/context'
import { Button, CitationChip, Card, CountPill, Notice, StateMessage } from '../components'
import { formatDate, formatDateTime } from '../format'
import { citedFacts, numbersFor, sourcesOf, summarySections, verifiedCitations, type Source } from './summarySources'
import { useChartEvidence, useEvidenceReady, usePatientId, useReloadPatient } from './workspace'
import './SummaryPage.css'

/** How often the screen asks again while a summary is being written. Writing takes 10
 * to 60 seconds, so 2 seconds shows it soon after without loading the API. */
export const POLL_MS = 2000

/** The Summary tab: a summary the model wrote from the verified
 * (approved) and corrected facts only, laid out as a clinical document: a card whose
 * header holds the title, when and by whom, and the actions, then a paper-like reading
 * column marked as the AI's, every sentence cited to the page its facts came from, and
 * a numbered list of original pages below it. A clinician asks for a new one; the worker
 * writes it while this screen asks again every 2 seconds. A failed attempt shows its
 * reason above the last good summary, never in its place, and a summary the record has
 * moved past says so. Notices are amber for failed and out of date, neutral while
 * writing; only the model's own words are violet. */
export default function SummaryPage() {
  const patientId = usePatientId()
  // Loads the heading again when an attempt starts or ends, so its Summary status
  // ("Writing…", "Up to date", "Failed") follows this tab.
  const reloadPatient = useReloadPatient()
  const { session } = useAuth()
  const canGenerate = session.status === 'signed-in' && session.user.role === 'clinician'

  const [view, setView] = useState<SummaryView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const ready = useEvidenceReady()

  const load = useCallback(
    () =>
      api.summary(patientId).then(
        (loaded) => {
          setView(loaded)
          setError(null)
        },
        (caught: unknown) => setError(errorMessage(caught)),
      ),
    [patientId],
  )

  useEffect(() => {
    void load()
  }, [load])

  const generating = view?.attempt?.status === 'generating'
  useEffect(() => {
    if (!generating) return
    const timer = window.setInterval(() => void load(), POLL_MS)
    return () => window.clearInterval(timer)
  }, [generating, load])

  // Keyboard focus and screen readers follow the attempt. The button pressed goes away
  // while the summary is written, so focus moves to the "Writing" notice; when it ends,
  // to the new summary's heading, or to the failure's "Generate again".
  const [announcement, setAnnouncement] = useState('')
  const writingNotice = useRef<HTMLDivElement>(null)
  const page = useRef<HTMLDivElement>(null)
  const wasGenerating = useRef(false)
  const attemptStatus = view?.attempt?.status
  const current = view?.current
  useEffect(() => {
    if (generating) {
      wasGenerating.current = true
      setAnnouncement('')
      writingNotice.current?.focus()
      return
    }
    if (!wasGenerating.current) return
    wasGenerating.current = false
    reloadPatient()
    if (attemptStatus === 'failed') {
      // The failure's Notice is an alert, so it is announced by itself.
      page.current?.querySelector<HTMLElement>('.summary-page__failed button')?.focus()
    } else if (current) {
      const count = current.sentences.length
      setAnnouncement(`The new summary is ready: ${count} ${count === 1 ? 'sentence' : 'sentences'}.`)
      const heading = page.current?.querySelector<HTMLElement>('.summary-page__summary h2')
      heading?.setAttribute('tabindex', '-1')
      heading?.focus()
    }
  }, [generating, attemptStatus, current, reloadPatient])

  async function generate() {
    setAsking(true)
    setRefused(null)
    try {
      setView(await api.generateSummary(patientId))
      reloadPatient()
    } catch (caught) {
      setRefused(errorMessage(caught))
    } finally {
      setAsking(false)
    }
  }

  if (error && view === null) return <StateMessage variant="error" onRetry={() => void load()}>{error}</StateMessage>
  // The sections come from the facts, so drawing before them would draw the page twice.
  if (view === null || !ready) return <StateMessage variant="loading" label="Loading the summary" />

  const { attempt } = view
  const generateButton = (label: string) =>
    canGenerate && (
      <Button
        variant={current ? 'secondary' : 'primary'}
        icon={RefreshCw}
        onClick={generate}
        disabled={asking || generating}
      >
        {label}
      </Button>
    )

  const writing = generating && (
    <div ref={writingNotice} tabIndex={-1} className="summary-page__writing">
      <Notice icon={LoaderCircle}>
        <p>Writing a new summary from the verified and corrected facts. This takes up to a minute.</p>
      </Notice>
    </div>
  )
  const problem = refused ?? error
  const news = problem ? <Notice tone="error">{problem}</Notice> : null
  // An out-of-date summary has a notice above it, whose place the writing one takes.
  // Otherwise news goes inside the card, in room it already holds, and moves nothing.
  const writingAbove = !current || current.out_of_date
  return (
    <div className="summary-page" ref={page}>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {writingAbove && writing}
      {attempt?.status === 'failed' && (
        <div className="summary-page__failed">
          <Notice tone="error">
            {/* The backend's reason is the whole message: what failed, and that the last
                summary is kept (backend/app/summary.py, failure_reason). */}
            <p className="summary-page__notice-text">{attempt.failure_reason}</p>
            <p className="small summary-page__notice-text">
              Asked for by {attempt.requested_by_name} on {formatDateTime(attempt.created_at)}.
            </p>
            {generateButton('Generate again')}
          </Notice>
        </div>
      )}
      {current?.out_of_date && !generating && (
        <Notice tone="warn">
          <p className="summary-page__notice-text">
            This summary is out of date. {current.out_of_date_reasons.join(' ')}
          </p>
          {generateButton('Generate new summary')}
        </Notice>
      )}
      {current ? (
        <SummaryCard
          summary={current}
          news={news ?? (!writingAbove && writing)}
          onCopy={() => { setRefused(null); setError(null) }}
          newButton={!current.out_of_date && attempt?.status !== 'failed' && generateButton('Generate new summary')}
        />
      ) : (
        !generating &&
        attempt?.status !== 'failed' && (
          <Card>
            <StateMessage
              variant="empty"
              art="summary"
              title="No summary yet"
              action={generateButton('Generate summary') || undefined}
            >
              {canGenerate
                ? 'Written from verified and corrected facts only, every sentence cited.'
                : 'A clinician can generate one once facts are approved.'}
            </StateMessage>
          </Card>
        )
      )}
      {!current && news}
    </div>
  )
}

/** The paper's AI mark: the model wrote it, and how many reviewed facts it cites. Only
 * approved and corrected facts reach the model (backend/app/summary.py), so every cited
 * fact is one a clinician confirmed; the screen calls an approved fact "verified". */
function writtenBy(summary: Summary): string {
  const count = new Set(summary.sentences.flatMap((s) => s.citations.map((c) => c.fact_id))).size
  return `AI-written · cites ${count} verified ${count === 1 ? 'fact' : 'facts'}`
}

/** The summary as plain text for a clinic note: each sentence with its source numbers,
 * then the sources, so the citations survive the paste. */
function clinicNoteText(summary: Summary): string {
  const { sources, numberOf } = sourcesOf(summary)
  const sentences = summary.sentences.map((sentence) => {
    const numbers = numbersFor(sentence, numberOf).map((n) => `[${n}]`).join('')
    return `${sentence.text} ${numbers}`.trim()
  })
  const sourceLines = sources.map((s) => `[${s.number}] ${s.filename}, page ${s.page}`)
  return [
    `Patient record summary (CareLoop, ${formatDateTime(summary.finished_at ?? summary.created_at)}), written by AI from clinician-reviewed facts.`,
    '',
    ...sentences,
    '',
    'Sources:',
    ...sourceLines,
  ].join('\n')
}

/** The summary as a document: the card header (title, when and by whom, the actions),
 * the clinical sections, and their sources. `newButton` is **Generate new summary**,
 * or nothing when a notice above already offers it. */
function SummaryCard({ summary, newButton, news, onCopy }: {
  summary: Summary
  newButton: ReactNode
  /** What the last action or load came to, beside the AI mark. */
  news: ReactNode
  onCopy: () => void
}) {
  const { sources, numberOf } = sourcesOf(summary)
  const [copied, setCopied] = useState<string | null>(null)
  const headingId = useId()
  const dropped = summary.dropped_count
  const facts = useChartEvidence()
  const sections = summarySections(summary, facts)

  async function copy() {
    onCopy()
    try {
      await navigator.clipboard.writeText(clinicNoteText(summary))
      setCopied('Copied to the clipboard, with its sources.')
    } catch {
      setCopied('The browser blocked copying. Select the summary and copy it instead.')
    }
  }

  return (
    <div className="summary-doc">
      <section className="card summary-doc__main summary-page__summary" aria-labelledby={headingId}>
        <header className="card__header summary-doc__header">
          <div className="summary-doc__heading">
            <h2 id={headingId}>Patient record summary</h2>
            <p className="summary-doc__meta num">
              Generated {formatDateTime(summary.finished_at ?? summary.created_at)} by {summary.requested_by_name}
            </p>
          </div>
          <div className="summary-doc__actions">
            {newButton}
            <Button variant="quiet" icon={Printer} onClick={() => window.print()}>
              Print
            </Button>
            <Button variant="primary" icon={ClipboardCopy} onClick={copy}>
              Copy to clinic note
            </Button>
          </div>
        </header>
        <div className="summary-doc__paper">
          <div className="summary-doc__top">
            <p className="summary-page__ai-mark">
              <CircleDashed aria-hidden="true" focusable="false" size={14} />
              {writtenBy(summary)}
            </p>
            <div className="summary-doc__news">
              {news}
              <p className="summary-doc__copied" role="status">{!news && copied}</p>
            </div>
          </div>
          <div className="summary-doc__body">
            {sections.map(([category, sentences]) => (
              <section key={category} className="summary-group">
                <h3>{category}</h3>
                <div>
                  {sentences.map((sentence, index) => {
                    const numbers = numbersFor(sentence, numberOf)
                    const linked = verifiedCitations(sentence, facts)
                    const dates = new Set(linked.map((fact) => fact.current.fact_date))
                    const date = linked.length === sentence.citations.length && dates.size === 1
                      ? linked[0]?.current.fact_date : null
                    return (
                      <div key={index} className="summary-page__sentence">
                        <span>{sentence.text}</span>
                        <span className="summary-page__citations">
                          {numbers.map((number) => {
                            const source = sources[number - 1]
                            return (
                              <CitationChip key={number} number={number} filename={source.filename} page={source.page}
                                href={documentPageUrl(source.documentId, source.page)}
                                facts={citedFacts(sentence, source, facts)} />
                            )
                          })}
                        </span>
                        <span className="summary-page__when">
                          {date ? formatDate(date) : numbers.length === 1 ? '1 source' : numbers.length + ' sources'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </section>
            ))}
          </div>
          <p className="summary-doc__footer">
            Rejected and pending facts are not included.{' '}
            {dropped === 1 ? '1 sentence was' : `${dropped} sentences were`} removed by the citation check.
          </p>
        </div>
      </section>
      <SourcesRail sources={sources} />
    </div>
  )
}

/** The numbered pages the summary cites, each with a link to the stored file there. */
function SourcesRail({ sources }: { sources: Source[] }) {
  const headingId = useId()
  return (
    <section className="card card--flush summary-doc__rail" aria-labelledby={headingId}>
      <header className="card__header summary-doc__rail-header">
        <h2 id={headingId}>Sources</h2>
        <CountPill count={sources.length} unit={sources.length === 1 ? 'page' : 'pages'} />
      </header>
      <table className="summary-sources">
        <thead className="visually-hidden">
          <tr>
            <th scope="col">No.</th>
            <th scope="col">File</th>
            <th scope="col">Page</th>
            <th scope="col">Original</th>
          </tr>
        </thead>
        <tbody>
          {sources.map((source) => (
            <tr key={source.number}>
              <th scope="row" className="summary-sources__number num">
                [{source.number}]
              </th>
              <td className="summary-sources__file">{source.filename}</td>
              <td className="summary-sources__page num">{source.page}</td>
              <td className="summary-sources__view">
                <a
                  className="summary-sources__link"
                  href={documentPageUrl(source.documentId, source.page)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`View ${source.filename}, page ${source.page}`}
                >
                  <ExternalLink aria-hidden="true" focusable="false" size={14} />
                  <span className="visually-hidden">View</span>
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
