import { useEffect, useRef, useState } from 'react'
import type { Concern } from '../../api/client'
import { Flag, MessageSquareText } from 'lucide-react'
import { Button } from '../../components'
import { formatDate } from '../../format'
import { ConcernForm, type ConcernFormProps } from './ConcernForm'

export interface ConcernControlProps {
  about: ConcernFormProps['about']
  /** The button's accessible name, which names what it is about:
   * "Something looks wrong with metformin". */
  label: string
  /** The patient already has an open concern about it. */
  open: boolean
  /** When they sent it, if known. */
  openedOn?: string | null
  /** What the box starts with, such as "This is not my document." */
  suggestion?: string
  /** After a concern is saved: the page announces it in its status region. */
  onSent: (concern: Concern) => void
}

/** **Something looks wrong**, on an item or a document: the button, the form it opens in
 * place, and, once a concern is open, "You told the clinic about this on 4 Dec 2026"
 * in place of the button. After sending, focus moves to that line; after Cancel, back
 * to the button (decision raggarwal24/010). */
export function ConcernControl({ about, label, open, openedOn = null, suggestion, onSent }: ConcernControlProps) {
  const [writing, setWriting] = useState(false)
  const [sentOn, setSentOn] = useState<string | null>(null)
  const [justSent, setJustSent] = useState(false)
  const [cancels, setCancels] = useState(0)
  const button = useRef<HTMLButtonElement>(null)
  const told = useRef<HTMLParagraphElement>(null)
  const when = sentOn ?? openedOn

  useEffect(() => {
    if (justSent) told.current?.focus()
  }, [justSent])
  useEffect(() => {
    if (cancels > 0) button.current?.focus()
  }, [cancels])

  if (open || sentOn !== null) {
    return (
      <p className="portal-told" ref={told} tabIndex={-1}>
        <MessageSquareText aria-hidden="true" focusable="false" size={15} />
        {when ? `You told the clinic about this on ${formatDate(when)}` : 'You told the clinic about this'}
      </p>
    )
  }
  if (writing) {
    return (
      <ConcernForm
        about={about}
        suggestion={suggestion}
        onSent={(concern) => {
          setWriting(false)
          setSentOn(concern.created_at)
          setJustSent(true)
          onSent(concern)
        }}
        onCancel={() => {
          setWriting(false)
          setCancels((n) => n + 1)
        }}
      />
    )
  }
  return (
    <div className="portal-item__actions">
      <Button ref={button} size="small" variant="quiet" icon={Flag} aria-label={label} onClick={() => setWriting(true)}>
        Something looks wrong
      </Button>
    </div>
  )
}
