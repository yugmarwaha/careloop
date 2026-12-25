import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { CircleDashed, ClipboardCopy, ExternalLink, LoaderCircle, Printer, RefreshCw } from 'lucide-react'
import { api, documentPageUrl, errorMessage, type Summary, type SummaryView } from '../api/client'
import { useAuth } from '../auth/context'
import { Button, CitationChip, Card, Notice, StateMessage } from '../components'
import { formatDateTime } from '../format'
import { citedFacts, numbersFor, sourcesOf } from './summarySources'
import { usePatientId, useReloadPatient } from './workspace'
import './SummaryPage.css'

/** How often the screen asks again while a summary is being written. Writing takes 10
 * to 60 seconds, so 2 seconds shows it soon after without loading the API. */
export const POLL_MS = 2000

/** The Summary tab (proposal section 5): a summary Gemini wrote from the verified
 * (approved) and corrected facts only, every sentence cited to the page its facts came
 * from, beside a numbered table of those pages. A clinician asks for a new one; the
 * worker writes it while this screen asks again every 2 seconds. A failed attempt shows
 * its reason above the last good summary, never in its place, and a summary the record
 * has moved past says so. Notices are amber for failed and out of date, neutral while
 * writing; only the model's own words are slate blue. */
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

  if (error && view === null) return <Notice tone="error">{error}</Notice>
  if (view === null) return <StateMessage variant="loading" label="Loading the summary" />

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

  return (
    <div className="summary-page" ref={page}>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      {refused && <Notice tone="error">{refused}</Notice>}
      {generating && (
        <div ref={writingNotice} tabIndex={-1} className="summary-page__writing">
          <Notice icon={LoaderCircle}>
            <p>Writing a new summary from the verified and corrected facts. This takes up to a minute.</p>
          </Notice>
        </div>
      )}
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
          newButton={!current.out_of_date && attempt?.status !== 'failed' && generateButton('Generate new summary')}
        />
      ) : (
        !generating &&
        attempt?.status !== 'failed' && (
          <Card>
            <StateMessage
              variant="empty"
              title="No summary yet"
              action={generateButton('Generate summary') || undefined}
            >
              {canGenerate
                ? 'A summary is written from the verified and corrected facts only, and each sentence links to its source.'
                : 'A clinician can generate one once facts are approved.'}
            </StateMessage>
          </Card>
        )
      )}
    </div>
  )
}

/** The card's AI mark: who wrote the summary, and how many reviewed facts it cites. Only
 * approved and corrected facts reach the model (backend/app/summary.py), so every cited
 * fact is one a clinician confirmed; the screen calls an approved fact "verified". */
function writtenBy(summary: Summary): string {
  const count = new Set(summary.sentences.flatMap((s) => s.citations.map((c) => c.fact_id))).size
  return `Written by Gemini, citing ${count} clinician-verified ${count === 1 ? 'fact' : 'facts'}`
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

function SummaryCard({ summary, newButton }: { summary: Summary; newButton: ReactNode }) {
  const { sources, numberOf } = sourcesOf(summary)
  const [copied, setCopied] = useState<string | null>(null)
  const dropped = summary.dropped_count

  async function copy() {
    try {
      await navigator.clipboard.writeText(clinicNoteText(summary))
      setCopied('Copied to the clipboard, with its sources.')
    } catch {
      setCopied('The browser blocked copying. Select the summary and copy it instead.')
    }
  }

  return (
    <div className="grid-12 summary-page__summary">
      <div className="col-8">
        <Card title="Patient record summary">
          <p className="small summary-page__ai-mark">
            <CircleDashed className="summary-page__ai-icon" aria-hidden="true" focusable="false" size={16} />
            {writtenBy(summary)}
          </p>
          <p className="small muted summary-page__meta">
            Generated {formatDateTime(summary.finished_at ?? summary.created_at)} by {summary.requested_by_name},
            from verified and corrected facts
          </p>
          <div className="button-row summary-page__actions">
            <Button variant="primary" icon={ClipboardCopy} onClick={copy}>
              Copy to clinic note
            </Button>
            <Button icon={Printer} onClick={() => window.print()}>
              Print
            </Button>
            {newButton}
            <p className="small summary-page__copied" role="status">
              {copied}
            </p>
          </div>
          <div className="summary-page__body">
            {summary.sentences.map((sentence, index) => (
              <p key={index} className="summary-page__sentence">
                {sentence.text}
                {numbersFor(sentence, numberOf).map((number) => {
                  const source = sources[number - 1]
                  return (
                    <CitationChip
                      key={number}
                      number={number}
                      filename={source.filename}
                      page={source.page}
                      href={documentPageUrl(source.documentId, source.page)}
                      facts={citedFacts(sentence, source)}
                    />
                  )
                })}
              </p>
            ))}
          </div>
          <p className="small muted summary-page__footer">
            Rejected and pending facts are not included.{' '}
            {dropped === 1 ? '1 sentence was' : `${dropped} sentences were`} removed by the citation check.
          </p>
        </Card>
      </div>
      <div className="col-4 summary-page__aside">
        <Card title="Sources" flush>
          <table className="data-table summary-page__sources">
            <thead>
              <tr>
                <th scope="col">No.</th>
                <th scope="col">File</th>
                <th scope="col" className="data-table__num">
                  Page
                </th>
                <th scope="col" className="summary-page__view">
                  <span className="visually-hidden">Original</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sources.map((source) => (
                <tr key={source.number}>
                  <th scope="row" className="num">
                    [{source.number}]
                  </th>
                  <td className="summary-page__file">{source.filename}</td>
                  <td className="data-table__num">{source.page}</td>
                  <td className="summary-page__view">
                    <a
                      className="summary-page__view-link"
                      href={documentPageUrl(source.documentId, source.page)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`View ${source.filename}, page ${source.page}`}
                    >
                      View
                      <ExternalLink aria-hidden="true" focusable="false" size={14} />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  )
}
