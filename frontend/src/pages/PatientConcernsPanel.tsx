import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { MessageCircleWarning } from 'lucide-react'
import { api, CONCERN_MAX, errorMessage, type Concern } from '../api/client'
import { Button, Card, Field, Notice } from '../components'
import { documentTypeName, formatDate } from '../format'
import './PatientConcernsPanel.css'

/** **Patient concerns** above the Documents tab's table (decision raggarwal24/015):
 * each open "Something looks wrong" from the patient's portal, with what it is about,
 * the patient's message and when, a link to the fact on the Facts tab, and **Answer**,
 * which the patient reads in Messages. A concern changes no fact: a clinician who finds
 * it right corrects the fact through the normal review, or staff hide the document.
 *
 * With nothing open the panel shows nothing, but its status region stays on the page,
 * so the answer to the last one is still announced (decision raggarwal24/010). */
export function PatientConcernsPanel({ patientId, onAnswered }: {
  patientId: number
  /** After an answer: the heading's count and the tab badge go down by one. */
  onAnswered: () => void
}) {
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
    ;(next ?? document.getElementById('documents-heading'))?.focus()
  }, [answeredCount])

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
        <Card title="Patient concerns">
          <p className="muted small">
            The patient sent these from their portal. Answer each once; your answer shows in
            their Messages. Correct a fact on the Facts tab, or hide a document below.
          </p>
          <ul className="plain-list patient-concerns__list">
            {concerns.map((concern) => (
              <li key={concern.id}>
                <ConcernItem patientId={patientId} concern={concern} onAnswered={answered} />
              </li>
            ))}
          </ul>
        </Card>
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
      <h3 id={titleId} tabIndex={-1} className="patient-concern__about">
        <MessageCircleWarning aria-hidden="true" focusable="false" size={16} />
        About {concernSubject(concern)}
      </h3>
      <p className="patient-concern__message">{concern.message}</p>
      <p className="small muted">
        Sent {formatDate(concern.created_at)}
        {concern.fact_id !== null && (
          <>
            {' · '}
            <Link to={`/patients/${patientId}/facts?fact=${concern.fact_id}`}>
              See {concern.fact_name ?? 'the fact'} on the Facts tab
            </Link>
          </>
        )}
      </p>
      <form className="patient-concern__answer" onSubmit={send} noValidate>
        <Field label="Answer for the patient" error={refused ?? undefined} required>
          {(control) => (
            <textarea
              {...control}
              rows={2}
              maxLength={CONCERN_MAX}
              value={answer}
              onChange={(event) => {
                setAnswer(event.target.value)
                setRefused(null)
              }}
            />
          )}
        </Field>
        <Button type="submit" size="small" variant="primary" disabled={sending}>
          {sending ? 'Sending…' : 'Answer'}
        </Button>
      </form>
    </article>
  )
}
