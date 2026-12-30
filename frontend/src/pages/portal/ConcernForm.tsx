import { ArrowRight, Check, FileText, HeartPulse, Send, X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { api, CONCERN_MAX, errorMessage, type Concern, type NewConcern } from '../../api/client'
import { Button, Field, Tip } from '../../components'
import { messagesFor } from '../../preferences/messages'
import './ConcernForm.css'

export interface ConcernFormProps {
  spanish?: boolean
  /** Only the id goes to the API. The name identifies the target in both steps. */
  about: { fact_id: number } | { document_id: number }
  targetName: string
  suggestion?: string
  onSent: (concern: Concern) => void
  onCancel: () => void
}

export function ConcernForm({ about, targetName, suggestion = '', onSent, onCancel, spanish = false }: ConcernFormProps) {
  const { portalConcern: words, cancel, required, rounds } = messagesFor(spanish ? 'es' : 'en')
  const [message, setMessage] = useState(suggestion)
  const [error, setError] = useState<string>()
  const [review, setReview] = useState(false)
  const [sending, setSending] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const titleId = useId()
  const targetId = useId()
  const isDocument = 'document_id' in about
  const Icon = isDocument ? FileText : HeartPulse

  useLayoutEffect(() => {
    const modal = dialog.current!
    if (modal.showModal) modal.showModal()
    else modal.setAttribute('open', '') // jsdom
    return () => modal.close?.()
  }, [])

  useLayoutEffect(() => {
    if (review) heading.current?.focus()
    else box.current?.focus()
  }, [review])

  function close() {
    if (sending) return
    dialog.current?.close?.()
    onCancel()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending) return
    if (!review) {
      if (!message.trim() || message.length > CONCERN_MAX) {
        setError(words.required(CONCERN_MAX))
        box.current?.focus()
        return
      }
      setError(undefined)
      setReview(true)
      return
    }

    setSending(true)
    try {
      const concern: NewConcern = { ...about, message: message.trim() }
      const saved = await api.portal.raiseConcern(concern)
      dialog.current?.close?.()
      onSent(saved)
    } catch (caught) {
      setError(errorMessage(caught))
      setSending(false)
      setReview(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="concern-form"
      aria-labelledby={titleId}
      aria-describedby={targetId}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <form onSubmit={submit} noValidate>
        <div className="concern-form__top">
          <div className="concern-form__steps">
            <span aria-hidden="true">{review ? <Check size={15} /> : 1}</span>
            <strong aria-current={!review ? 'step' : undefined}>{words.write}</strong>
            <i aria-hidden="true" />
            <span aria-hidden="true" className={review ? undefined : 'concern-form__next'}>2</span>
            <strong aria-current={review ? 'step' : undefined}>{words.review}</strong>
          </div>
          <Button className="has-tip" variant="quiet" aria-label={rounds.close} onClick={close} disabled={sending}>
            <X size={20} aria-hidden="true" />
            <Tip>{rounds.close}</Tip>
          </Button>
        </div>
        <h2 id={titleId} tabIndex={-1} ref={heading}>{review ? words.reviewTitle : words.report}</h2>
        <p className="concern-form__note">{words.note}</p>
        <div className="concern-form__target" id={targetId}>
          <Icon size={20} aria-hidden="true" />
          <div>
            <small>{isDocument ? words.document : words.item}</small>
            <strong dir="auto">{targetName}</strong>
          </div>
        </div>
        {review ? (
          <div className="field">
            <strong className="field__label">
              {words.prompt}
              {/* Holds the space of Write's label, which may wrap. */}
              <span className="concern-form__spare" aria-hidden="true" data-label={required} />
            </strong>
            <div className="concern-form__review" dir="auto">{message.trim()}</div>
          </div>
        ) : (
          <Field label={words.prompt} hint={words.length(message.length, CONCERN_MAX)} error={error} required>
            {(control) => (
              <textarea
                {...control}
                ref={box}
                placeholder={words.placeholder}
                maxLength={CONCERN_MAX}
                value={message}
                onChange={(event) => {
                  setMessage(event.target.value)
                  setError(undefined)
                }}
              />
            )}
          </Field>
        )}
        <div className="concern-form__actions">
          <Button onClick={review ? () => setReview(false) : close} disabled={sending}>
            <StableLabel options={[words.edit, cancel]}>{review ? words.edit : cancel}</StableLabel>
          </Button>
          <Button type="submit" variant="primary" disabled={sending}>
            <StableLabel live options={[words.sending, words.send, words.preview]}>
              {sending ? words.sending : review ? words.send : words.preview}
            </StableLabel>
            {review ? <Send size={17} aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

/** A button label that keeps the width of its longest wording, so the buttons stay put
 * when it changes. The spare wordings are drawn by CSS, never read out. */
function StableLabel({ options, live, children }: { options: string[]; live?: boolean; children: string }) {
  return (
    <span className="concern-form__label">
      <span aria-live={live ? 'polite' : undefined}>{children}</span>
      {options.map((option) => <span key={option} className="concern-form__spare" aria-hidden="true" data-label={option} />)}
    </span>
  )
}
