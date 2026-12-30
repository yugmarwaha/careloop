import { useEffect, useRef, useState } from 'react'
import type { Concern } from '../../api/client'
import { Flag, MessageSquareText } from 'lucide-react'
import { Button } from '../../components'
import { messagesFor } from '../../preferences/messages'
import { portalDate } from './words'
import { ConcernForm, type ConcernFormProps } from './ConcernForm'

export interface ConcernControlProps {
  spanish?: boolean
  targetName: string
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

export function ConcernControl({
  about, targetName, label, open, openedOn = null, suggestion, onSent, spanish = false,
}: ConcernControlProps) {
  const words = messagesFor(spanish ? 'es' : 'en').portalConcern
  const [writing, setWriting] = useState(false)
  const [sentOn, setSentOn] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const told = useRef<HTMLParagraphElement>(null)
  const when = sentOn ?? openedOn

  useEffect(() => {
    if (sentOn) told.current?.focus()
  }, [sentOn])

  if (open || sentOn !== null) {
    return (
      <p className="portal-told" ref={told} tabIndex={-1}>
        <MessageSquareText aria-hidden="true" focusable="false" size={15} />
        {words.told(when && portalDate(when, spanish))}
      </p>
    )
  }
  return (
    <>
      <div className="portal-item__actions">
        <Button
          ref={button}
          size="small"
          variant="quiet"
          icon={Flag}
          aria-label={label}
          aria-haspopup="dialog"
          onClick={() => setWriting(true)}
        >
          {words.report}
        </Button>
      </div>
      {writing && (
        <ConcernForm
          about={about}
          targetName={targetName}
          spanish={spanish}
          suggestion={suggestion}
          onSent={(concern) => {
            setWriting(false)
            setSentOn(concern.created_at)
            onSent(concern)
          }}
          onCancel={() => {
            setWriting(false)
            button.current?.focus()
          }}
        />
      )}
    </>
  )
}
