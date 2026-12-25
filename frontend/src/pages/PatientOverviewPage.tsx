import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { CircleCheck, CircleDashed, LoaderCircle, RefreshCw, TriangleAlert } from 'lucide-react'
import {
  api,
  documentPageUrl,
  errorMessage,
  type PatientOverview,
  type PatientOverviewView,
} from '../api/client'
import { useAuth } from '../auth/context'
import { Button, Card, CitationChip, Notice, StateMessage, StatusLabel } from '../components'
import { formatDate, formatDateTime } from '../format'
import { citedFacts, numbersFor, sourcesOf } from './summarySources'
import { POLL_MS } from './SummaryPage'
import { usePatientId, useReloadPatient } from './workspace'
import './PatientOverviewPage.css'

/** The Patient overview tab (decision raggarwal24/015): the few plain sentences the model
 * writes to the patient from the facts on documents they can see, which a clinician
 * makes, checks and approves for the patient's portal. In the Summary tab's document
 * language: the overview on paper as the patient will read it (its card header holds
 * **Make patient overview** for a clinician, disabled while one is written, with the tab
 * asking again every `POLL_MS`), each sentence's sources for staff under it, and an
 * Approval rail beside it: what blocks approval (not Ready, out of date, open
 * conflicts), **Approve for patient** for a clinician when nothing does, and then who
 * approved it and when. A failed attempt's reason shows above. The patient sees it only
 * while it is approved and current. */
export default function PatientOverviewPage() {
  const patientId = usePatientId()
  const reloadPatient = useReloadPatient()
  const { session } = useAuth()
  const isClinician = session.status === 'signed-in' && session.user.role === 'clinician'

  const [view, setView] = useState<PatientOverviewView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const writing = useRef<HTMLDivElement>(null)
  const approvedLine = useRef<HTMLParagraphElement>(null)
  const [focusApproved, setFocusApproved] = useState(0)

  const load = useCallback(
    () =>
      api.patientOverview(patientId).then(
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
    writing.current?.focus()
    const timer = window.setInterval(() => void load(), POLL_MS)
    return () => window.clearInterval(timer)
  }, [generating, load])

  // When a new overview is done, say so; the heading's counts do not change with it.
  const wasGenerating = useRef(false)
  useEffect(() => {
    if (generating) {
      wasGenerating.current = true
      return
    }
    if (!wasGenerating.current || !view) return
    wasGenerating.current = false
    setAnnouncement(view.attempt?.status === 'failed'
      ? 'The overview could not be made.'
      : 'The new overview is ready to check.')
  }, [generating, view])

  useEffect(() => {
    if (focusApproved > 0) approvedLine.current?.focus()
  }, [focusApproved])

  async function make() {
    setBusy(true)
    setRefused(null)
    try {
      setView(await api.makePatientOverview(patientId))
    } catch (caught) {
      setRefused(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  async function approve(overview: PatientOverview) {
    setBusy(true)
    setRefused(null)
    try {
      setView(await api.approvePatientOverview(patientId, overview.id))
      setAnnouncement('Approved. The patient sees it in their portal.')
      setFocusApproved((n) => n + 1)
      reloadPatient()
    } catch (caught) {
      setRefused(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  if (error && view === null) {
    return (
      <StateMessage variant="error" onRetry={() => void load()}>
        {error}
      </StateMessage>
    )
  }
  if (view === null) return <StateMessage variant="loading" label="Loading the patient overview" />

  const { current, attempt } = view
  // The one way to ask for an overview: primary while there is none, else secondary,
  // since Approve is then the main action.
  const makeButton = isClinician && (
    <Button variant={current ? 'secondary' : 'primary'} icon={RefreshCw} onClick={make} disabled={busy || generating}>
      Make patient overview
    </Button>
  )
  return (
    <div className="patient-overview-page">
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      {refused && <Notice tone="error">{refused}</Notice>}
      {generating && (
        <div ref={writing} tabIndex={-1} className="patient-overview-page__writing">
          <Notice icon={LoaderCircle}>
            <p>Writing an overview from the verified facts the patient can see. This takes up to a minute.</p>
          </Notice>
        </div>
      )}
      {attempt?.status === 'failed' && (
        <Notice tone="error">
          <p>{attempt.failure_reason}</p>
          <p className="small">
            Asked for by {attempt.requested_by_name} on {formatDateTime(attempt.created_at)}.
          </p>
        </Notice>
      )}
      {current ? (
        <Overview
          overview={current}
          makeButton={makeButton}
          canApprove={isClinician}
          busy={busy}
          onApprove={() => void approve(current)}
          approvedLine={approvedLine}
        />
      ) : (
        <Card>
          <StateMessage variant="empty" art="summary" title="No patient overview yet" action={makeButton || undefined}>
            {isClinician
              ? 'Make one once facts are approved. The patient sees it only after you approve it.'
              : 'A clinician makes one, checks it and approves it for the patient.'}
          </StateMessage>
        </Card>
      )}
    </div>
  )
}

function Overview({ overview, makeButton, canApprove, busy, onApprove, approvedLine }: {
  overview: PatientOverview
  makeButton: ReactNode
  canApprove: boolean
  busy: boolean
  onApprove: () => void
  approvedLine: RefObject<HTMLParagraphElement | null>
}) {
  const { sources, numberOf } = sourcesOf(overview)
  const dropped = overview.dropped_count
  const readId = useId()
  const sourcesId = useId()
  const approvalId = useId()
  const blocked = overview.approval_blockers.length > 0
  return (
    <div className="overview-doc">
      <div className="overview-doc__main">
        <section className="card overview-doc__card" aria-labelledby={readId}>
          <header className="card__header overview-doc__header">
            <div className="overview-doc__heading">
              <h2 id={readId}>What the patient will read</h2>
              <p className="overview-doc__meta num">
                Written {formatDateTime(overview.finished_at ?? overview.created_at)} · asked for by{' '}
                {overview.requested_by_name}
              </p>
            </div>
            {makeButton}
          </header>
          <div className="overview-doc__paper">
            <p className="overview-doc__ai-mark">
              <CircleDashed aria-hidden="true" focusable="false" size={14} />
              AI-written in plain language
            </p>
            <p className="patient-overview-page__patient-view">
              {overview.sentences.map((sentence) => sentence.text).join(' ')}
            </p>
          </div>
        </section>
        <section className="card overview-doc__card" aria-labelledby={sourcesId}>
          <header className="card__header overview-doc__header">
            <h2 id={sourcesId}>Sources, for staff</h2>
            <span className="overview-doc__meta">
              {dropped === 1 ? '1 sentence was' : `${dropped} sentences were`} removed by the checks
            </span>
          </header>
          <ol className="overview-doc__sentences">
            {overview.sentences.map((sentence, index) => (
              <li key={index}>
                {sentence.text}
                {numbersFor(sentence, numberOf).map((number) => {
                  const source = sources[number - 1]
                  return (
                    <CitationChip key={number} number={number} filename={source.filename} page={source.page}
                      href={documentPageUrl(source.documentId, source.page)} facts={citedFacts(sentence, source)} />
                  )
                })}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <section className="card overview-doc__rail" aria-labelledby={approvalId}>
        <header className="card__header overview-doc__header">
          <h2 id={approvalId}>Approval</h2>
          {overview.approved ? (
            <StatusLabel tone="human" icon={CircleCheck}>Approved</StatusLabel>
          ) : blocked ? (
            <StatusLabel tone="caution">Blocked</StatusLabel>
          ) : (
            <StatusLabel tone="ai">Not approved</StatusLabel>
          )}
        </header>
        <div className="overview-doc__approval">
          {overview.approved ? (
            <p ref={approvedLine} tabIndex={-1} className="patient-overview-page__approved">
              Approved by {overview.approved_by_name} on {formatDate(overview.approved_at!)}. The patient
              sees it in their portal.
            </p>
          ) : blocked ? (
            <div className="overview-doc__blockers">
              <p>It cannot be approved yet:</p>
              <ul>
                {overview.approval_blockers.map((blocker) => (
                  <li key={blocker}>
                    <TriangleAlert aria-hidden="true" focusable="false" size={14} />
                    <span>{blocker}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p>Nothing blocks it. Read it as the patient will, then approve it.</p>
          )}
          {canApprove && !overview.approved && (
            <Button variant="primary" icon={CircleCheck} onClick={onApprove} disabled={busy || blocked}>
              Approve for patient
            </Button>
          )}
        </div>
      </section>
    </div>
  )
}
