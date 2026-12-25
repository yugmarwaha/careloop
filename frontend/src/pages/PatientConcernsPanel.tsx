import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, MessageCircleWarning } from 'lucide-react'
import { api, CONCERN_MAX, errorMessage, type Concern } from '../api/client'
import { Button, CountPill, Field, Notice } from '../components'
import { documentTypeName, formatDate } from '../format'
import './PatientConcernsPanel.css'

/** **Patient concerns** above the Documents card (decision raggarwal24/015): an inbox of
 * each open "Something looks wrong" from the patient's portal, with what it is about,
 * the patient's message, when, a link to the fact, and **Answer**, which the patient
 * reads in Messages. A concern changes no fact: a clinician who finds it right corrects
 * the fact through the normal review, or staff hide the document.
 *
 * With nothing open the panel shows nothing, but its status region stays on the page,
 * so the answer to the last one is still announced (decision raggarwal24/010). */
export function PatientConcernsPanel({ patientId, onAnswered, focusWhenEmpty }: {
  patientId: number
  /** After an answer: the heading's count and the tab badge go down by one. */
  onAnswered: () => void
  /** The id of the element to focus once the last concern is answered. */
  focusWhenEmpty: string
}) {
  const headingId = useId()
  const [concerns, setConcerns] = useState<Concern[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [answeredCount, setAnsweredCount] = useState(0)
  const panel = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    api.patientConcerns(patientId, 'open').then(
      (open) => {
        setConcerns(open)
        setError(null)
      },
      (caught: unknown) => setError(errorMessage(caught)),
    )
  }, [patientId])
  useEffect(load, [load])

  // After an answer the form is gone, so focus goes to the next concern's heading, or,
  // with none left, to the documents below.
  useEffect(() => {
    if (answeredCount === 0) return
    const next = panel.current?.querySelector<HTMLElement>('.patient-concern h3')
    ;(next ?? document.getElementById(focusWhenEmpty))?.focus()
  }, [answeredCount, focusWhenEmpty])

  function answered(concern: Concern) {
    const rest = (concerns ?? []).filter((c) => c.id !== concern.id)
    setConcerns(rest)
    setAnnouncement('Your answer is sent. The patient reads it in Messages.')
    onAnswered()
    setAnsweredCount((n) => n + 1)
  }

  return (
    <div ref={panel} className="patient-concerns">
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {error && concerns === null && (
        <Notice tone="error">The patient's concerns could not be loaded. {error}</Notice>
      )}
      {concerns && concerns.length > 0 && (
        <section className="card card--flush patient-concerns__card" aria-labelledby={headingId}>
          <header className="card__header">
            <h2 id={headingId} className="patient-concerns__title">
              <MessageCircleWarning className="patient-concerns__title-icon" aria-hidden="true" focusable="false" size={16} />
              Patient concerns
            </h2>
            <CountPill count={concerns.length} unit="open" tone="caution" />
          </header>
          <ul className="plain-list patient-concerns__list">
            {concerns.map((concern) => (
              <li key={concern.id}>
                <ConcernItem patientId={patientId} concern={concern} onAnswered={answered} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/** What a concern is about, for staff: the fact's name, or the document. */
function concernSubject(concern: Concern): string {
  return concern.fact_name ?? `${documentTypeName(concern.doc_type)} ${concern.document_filename}`
}

function ConcernItem({ patientId, concern, onAnswered }: {
  patientId: number
  concern: Concern
  onAnswered: (concern: Concern) => void
}) {
  const titleId = useId()
  const [answer, setAnswer] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  async function send(event: FormEvent) {
    event.preventDefault()
    if (!answer.trim()) {
      setRefused('Write an answer for the patient.')
      return
    }
    setSending(true)
    try {
      onAnswered(await api.answerConcern(concern.id, answer))
    } catch (caught) {
      setRefused(errorMessage(caught))
      setSending(false)
    }
  }

  return (
    <article className="patient-concern" aria-labelledby={titleId}>
      <div className="patient-concern__body">
        <div className="patient-concern__head">
          <h3 id={titleId} tabIndex={-1} className="patient-concern__about">
            About {concernSubject(concern)}
          </h3>{' '}
          <span className="patient-concern__meta">
            Sent <time dateTime={concern.created_at} className="num">{formatDate(concern.created_at)}</time>
          </span>
        </div>
        <p className="patient-concern__message">{concern.message}</p>
        {concern.fact_id !== null && (
          <Link className="patient-concern__fact" to={`/patients/${patientId}/facts?fact=${concern.fact_id}`}>
            See {concern.fact_name ?? 'the fact'} on the Facts tab
            <ArrowUpRight aria-hidden="true" focusable="false" size={14} />
          </Link>
        )}
      </div>
      <form className="patient-concern__answer" onSubmit={send} noValidate>
        <Field label="Answer for the patient" error={refused ?? undefined} required labelHidden>
          {(control) => (
            <textarea
              {...control}
              rows={2}
              maxLength={CONCERN_MAX}
              placeholder="Answer for the patient…"
              value={answer}
              onChange={(event) => {
                setAnswer(event.target.value)
                setRefused(null)
              }}
            />
          )}
        </Field>
        <Button type="submit" disabled={sending}>
          {sending ? 'Sending…' : 'Answer'}
        </Button>
      </form>
    </article>
  )
}
