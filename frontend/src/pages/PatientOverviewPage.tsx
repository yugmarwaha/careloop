import { Link } from 'react-router'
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
import { useChartEvidence, useEvidenceReady, usePatientId, useReloadPatient } from './workspace'
import './PatientOverviewPage.css'

export default function PatientOverviewPage() {
  const patientId = usePatientId()
  const reloadPatient = useReloadPatient()
  const { session } = useAuth()
  const isClinician = session.status === 'signed-in' && session.user.role === 'clinician'

  const [view, setView] = useState<PatientOverviewView | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Shown beside the button that was refused.
  const [refused, setRefused] = useState<{ action: 'make' | 'approve'; message: string } | null>(null)
  const ready = useEvidenceReady()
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
      setRefused({ action: 'make', message: errorMessage(caught) })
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
      setRefused({ action: 'approve', message: errorMessage(caught) })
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
  // Each sentence is as tall as the quotes beside it, so drawing before them would draw
  // the page twice.
  if (view === null || !ready) return <StateMessage variant="loading" label="Loading the patient overview" />

  const { current, attempt } = view
  // The one way to ask for an overview: primary while there is none, else secondary,
  // since Approve is then the main action.
  const makeButton = isClinician && (
    <Button variant={current ? 'secondary' : 'primary'} icon={RefreshCw} onClick={make} disabled={busy || generating}>
      Make patient overview
    </Button>
  )
  const problem = refused?.action === 'make' ? refused.message : error
  // Inside the card, in room it already holds, so news of the last action moves nothing.
  const news = problem ? <Notice tone="error">{problem}</Notice> : generating && (
    <div ref={writing} tabIndex={-1} className="patient-overview-page__writing">
      <Notice icon={LoaderCircle}>
        <p>Writing an overview from the verified facts the patient can see. This takes up to a minute.</p>
      </Notice>
    </div>
  )
  return (
    <div className="patient-overview-page">
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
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
          news={news}
          approveRefused={refused?.action === 'approve' ? refused.message : null}
          canApprove={isClinician}
          busy={busy || generating}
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
      {!current && news}
    </div>
  )
}

function Overview({ overview, makeButton, news, approveRefused, canApprove, busy, onApprove, approvedLine }: {
  overview: PatientOverview
  makeButton: ReactNode
  /** What the last request for an overview, or load, came to. */
  news: ReactNode
  approveRefused: string | null
  canApprove: boolean
  busy: boolean
  onApprove: () => void
  approvedLine: RefObject<HTMLParagraphElement | null>
}) {
  const { sources, numberOf } = sourcesOf(overview)
  const facts = useChartEvidence()
  const patientId = usePatientId()
  const dropped = overview.dropped_count
  const readId = useId()
  const sourcesId = useId()
  const approvalId = useId()
  const blockers = overview.out_of_date && !overview.approval_blockers.length
    ? ['This overview is out of date. Make a new overview before approval.']
    : overview.approval_blockers
  const blocked = blockers.length > 0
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
          <div className="overview-doc__paper overview-doc__top">
            <p className="overview-doc__ai-mark">
              <CircleDashed aria-hidden="true" focusable="false" size={14} />
              AI-written in plain language
            </p>
            <div className="overview-doc__news">{news}</div>
          </div>
          <section aria-labelledby={sourcesId}>
            <div className="overview-doc__labels">
              <span aria-hidden="true">Patient wording</span>
              <h3 id={sourcesId}>Sources, for staff</h3>
            </div>
            <ol className="overview-doc__sentences">
              {overview.sentences.map((sentence, index) => (
                <li key={index}>
                  <p className="patient-overview-page__patient-view">{sentence.text}</p>
                  <div className="overview-doc__sources">
                    <strong className="overview-doc__mobile-label">Staff source</strong>
                    {numbersFor(sentence, numberOf).map((number) => {
                      const source = sources[number - 1]
                      const evidence = citedFacts(sentence, source, facts)
                      return (
                        <div key={number}>
                          {evidence.map(fact => fact.quote && <blockquote key={fact.id}>{fact.quote}</blockquote>)}
                          <span>{source.filename} · p. {source.page}</span>
                          <CitationChip number={number} filename={source.filename} page={source.page}
                            href={documentPageUrl(source.documentId, source.page)} facts={evidence} />
                        </div>
                      )
                    })}
                  </div>
                </li>
              ))}
            </ol>
            <p className="overview-doc__checks">
              {dropped === 1 ? '1 sentence was' : `${dropped} sentences were`} removed by the checks
            </p>
          </section>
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
                {blockers.map((blocker) => (
                  <li key={blocker}>
                    <TriangleAlert aria-hidden="true" focusable="false" size={14} />
                    <span>{blocker}</span>
                  </li>
                ))}
              </ul>
              {blockers.some(reason => /possible conflicts?\b/i.test(reason)) &&
                <Link to={`/patients/${patientId}/conflicts`}>Review conflicts</Link>}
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
        {approveRefused && <Notice tone="error">{approveRefused}</Notice>}
      </section>
    </div>
  )
}
