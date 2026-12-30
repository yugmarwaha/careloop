import { useCallback, useEffect, useRef } from 'react'
import { CircleCheck, X } from 'lucide-react'
import { useText } from '../preferences/context'
import './AdminToast.css'

/** Confirms a saved admin change over the page's corner, so the page itself never moves.
 * Keep it mounted with an empty message: its status region must exist before the news. */
export function AdminToast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  const text = useText()
  const button = useRef<HTMLButtonElement>(null)
  const latest = useRef(onDismiss)
  useEffect(() => { latest.current = onDismiss })
  const close = useCallback(() => {
    if (button.current === document.activeElement) document.getElementById('main')?.focus({ preventScroll: true })
    latest.current()
  }, [])
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(close, 6000)
    return () => window.clearTimeout(timer)
  }, [message, close])
  return (
    <div className={message ? 'admin-toast' : 'visually-hidden'}>
      {message && <CircleCheck size={20} aria-hidden="true" />}
      <span role="status">{message}</span>
      {message && (
        <button ref={button} type="button" aria-label={text.dismissNotification} onClick={close}>
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
