import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, CheckCircle2, FileText, MessagesSquare, Pill, Send } from 'lucide-react'
import { api, CONCERN_MAX, errorMessage, type Concern, type PatientDocument } from '../api/client'
import { Button, Field, StateMessage } from '../components'
import { usePreferences, useText } from '../preferences/context'
import { portalDate, portalType } from './portal/words'
import './PatientConcernsPanel.css'

interface PanelProps {
  documents: PatientDocument[] | null
  patientId: number
  patientName?: string
  /** How many concerns the chart header counts, to hold their room while they load. */
  expected?: number
  onAnswered: () => void
  onSource: (documentId: number) => void
  sourceDisabled: boolean
}

function subject(concern: Concern) {
  return concern.fact_name || concern.document_filename
}

/** Keep drafts in rows keyed to their concern. Sending removes only the answered row. */
export function PatientConcernsPanel({ documents, expected = 0, onAnswered, ...props }: PanelProps) {
  const { patientId, patientName } = props
  const words = useText().staffReplies
  const headingId = useId()
  const [concerns, setConcerns] = useState<Concern[] | null>(null)
  const [error, setError] = useState<string>()
  const [attempt, retry] = useState(0)
  const [sending, setSending] = useState<number | null>(null)
  const [sent, setSent] = useState<Concern>()
  const status = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    api.patientConcerns(patientId, 'open').then(
      rows => { if (live) setConcerns(rows) },
      caught => { if (live) setError(errorMessage(caught)) },
    )
    return () => { live = false }
  }, [patientId, attempt])

  useEffect(() => {
    if (sent) status.current?.focus()
  }, [sent])

  async function reply(concern: Concern, answer: string) {
    if (sending !== null) return
    setSending(concern.id)
    try {
      await api.answerConcern(concern.id, answer)
      setConcerns(rows => rows?.filter(row => row.id !== concern.id) ?? [])
      setSent(concern)
      onAnswered()
    } finally {
      setSending(null)
    }
  }

  const source = sent && documents?.find(doc => doc.id === sent.document_id)
  const confirmation = !source ? words.saved : source.portal_hidden_at ? words.hidden : words.sent(patientName)

  return (
    <section className="patient-concerns" aria-labelledby={headingId}>
      <header className="patient-concerns__header">
        <MessagesSquare size={19} aria-hidden="true" />
        <h2 id={headingId}>{words.title}</h2>
        {!!concerns?.length && <span>{words.open(concerns.length)}</span>}
      </header>
      <div role="status" ref={status} tabIndex={-1} className="patient-concerns__sent">
        {sent && <><CheckCircle2 size={17} aria-hidden="true" />{subject(sent)} · {confirmation}</>}
      </div>
      {error ? (
        <StateMessage variant="error" onRetry={() => { setError(undefined); retry(n => n + 1) }}>
          {words.failed} {error}
        </StateMessage>
      ) : !concerns ? (
        <div className="patient-concerns__loading" style={{ '--expected': expected } as CSSProperties}>
          <span className="visually-hidden" role="status">{words.loading}</span>
        </div>
      ) : !concerns.length && !sent ? (
        <p className="patient-concerns__empty">{words.empty(patientName)}</p>
      ) : concerns.map(concern => (
        <ConcernItem key={concern.id} {...props} concern={concern} sending={sending} onReply={reply} />
      ))}
    </section>
  )
}

interface RowProps extends Omit<PanelProps, 'onAnswered' | 'documents' | 'expected'> {
  concern: Concern
  sending: number | null
  onReply: (concern: Concern, answer: string) => Promise<void>
}

function ConcernItem({ patientId, patientName, concern, onSource, sourceDisabled, sending, onReply }: RowProps) {
  const { text: { staffReplies: words }, language } = usePreferences()
  const countId = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const [answer, setAnswer] = useState('')
  const [refused, setRefused] = useState<string>()
  const title = subject(concern)
  const spanish = language === 'es'
  const source = portalType(concern.doc_type, spanish)
  const busy = sending === concern.id
  const Icon = concern.fact_id === null ? FileText : Pill

  async function send(event: FormEvent) {
    event.preventDefault()
    if (sending !== null) return
    if (!answer.trim() || answer.length > CONCERN_MAX) {
      setRefused(words.required(CONCERN_MAX))
      input.current?.focus()
      return
    }
    setRefused(undefined)
    try {
      await onReply(concern, answer.trim())
    } catch (caught) {
      setRefused(errorMessage(caught))
      input.current?.focus()
    }
  }

  return (
    <article className="patient-concern" aria-label={words.subject(title)}>
      <div>
        <div className="patient-concern__head">
          <Icon size={17} aria-hidden="true" />
          <h3>{title}</h3>
          <time dateTime={concern.created_at}>{portalDate(concern.created_at, spanish)}</time>
        </div>
        <p className="patient-concern__message">{concern.message}</p>
        <div className="patient-concern__links">
          <button type="button" disabled={sourceDisabled} onClick={() => onSource(concern.document_id)}
            aria-label={`${source} · ${concern.document_filename}`}>
            {source}<ArrowUpRight aria-hidden="true" size={15} />
          </button>
          {concern.fact_id !== null && (
            <Link to={`/patients/${patientId}/facts?fact=${concern.fact_id}`}>{words.fact(concern.fact_name)}</Link>
          )}
        </div>
      </div>
      <form onSubmit={send} noValidate>
        <Field label={words.label(title)} error={refused} labelHidden>
          {control => (
            <textarea
              {...control}
              aria-describedby={[control['aria-describedby'], countId].filter(Boolean).join(' ')}
              required
              rows={2}
              ref={input}
              readOnly={busy}
              maxLength={CONCERN_MAX}
              placeholder={words.placeholder(patientName)}
              value={answer}
              onChange={event => { setAnswer(event.target.value); setRefused(undefined) }}
            />
          )}
        </Field>
        <div className="patient-concern__actions">
          <small id={countId}>{answer.length}/{CONCERN_MAX}</small>
          <Button type="submit" icon={busy ? undefined : Send} variant="primary" disabled={sending !== null}>
            {busy ? words.sending : words.send}
          </Button>
        </div>
      </form>
    </article>
  )
}
