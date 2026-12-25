import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, CONCERN_MAX, errorMessage, type Concern, type NewConcern } from '../../api/client'
import { Button, Field } from '../../components'

export interface ConcernFormProps {
  /** What the concern is about, without the message. */
  about: { fact_id: number } | { document_id: number }
  /** What the patient sees first in the box, such as "This is not my document." */
  suggestion?: string
  /** Called with the saved concern; the caller closes the form and moves focus. */
  onSent: (concern: Concern) => void
  onCancel: () => void
}

/** "Something looks wrong", opened in place: a message of 1 to 1,000 characters for
 * the clinic, with a counter. Focus starts in the box. The server's refusals (one
 * already open on this item, 20 in a day) are shown on the field in its own words. */
export function ConcernForm({ about, suggestion = '', onSent, onCancel }: ConcernFormProps) {
  const [message, setMessage] = useState(suggestion)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    box.current?.focus()
  }, [])

  async function send(event: FormEvent) {
    event.preventDefault()
    if (!message.trim()) {
      setError('Write what looks wrong.')
      box.current?.focus()
      return
    }
    setSending(true)
    try {
      const concern: NewConcern = { ...about, message }
      onSent(await api.portal.raiseConcern(concern))
    } catch (caught) {
      setError(errorMessage(caught))
      setSending(false)
      box.current?.focus()
    }
  }

  return (
    <form className="concern-form" onSubmit={send} noValidate>
      <Field
        label="What looks wrong?"
        hint={`${message.length.toLocaleString('en-US')} of ${CONCERN_MAX.toLocaleString('en-US')} characters`}
        error={error ?? undefined}
        required
      >
        {(control) => (
          <textarea
            {...control}
            ref={box}
            rows={4}
            maxLength={CONCERN_MAX}
            value={message}
            onChange={(event) => {
              setMessage(event.target.value)
              setError(null)
            }}
          />
        )}
      </Field>
      <div className="button-row">
        <Button type="submit" variant="primary" disabled={sending}>
          {sending ? 'Sending…' : 'Send to my clinic'}
        </Button>
        <Button onClick={onCancel} disabled={sending}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
