import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, CircleCheck, Keyboard, Pencil, RotateCcw, TriangleAlert, X } from 'lucide-react'
import type { FactStatus } from '../api/client'
import { Button } from './Button'
import { Tip } from './Tip'
import { KEY_OF, REVIEW_SHORTCUTS, type ReviewAction } from './reviewShortcuts'
import './ReviewActionBar.css'

export interface ReviewUndo {
  /** What was decided, such as "Approved: penicillin (rash)". */
  message: string
  /** The Undo button's accessible name, such as "Undo approving penicillin (rash)". */
  label: string
  busy: boolean
  error: string | null
  onUndo: () => void
  onDismiss: () => void
}

export interface ReviewActionBarProps {
  /** The selected fact in words, for the buttons' names ("Approve metformin 500 mg"). */
  name: string
  status: FactStatus
  /** 1-based place of the selected fact among those shown, and how many there are. */
  position: number
  total: number
  busy: boolean
  onReopen?: () => void
  onAction: (action: ReviewAction) => void
  shortcuts: boolean
  onShortcutsChange: (on: boolean) => void
  /** Changes when a button should take focus back, such as Approve after a Cancel. */
  focus?: { action: 'approve' | 'correct' | 'reject'; request: number } | null
  /** Why a one-click decision was refused, announced at once. */
  refused?: string | null
  /** The last decision, with **Undo**, until the next one or until dismissed. */
  undo?: ReviewUndo | null
}

/** A shortcut's letter inside its button while the keys are on, so the keys teach
 * themselves. Hidden from screen readers: `aria-keyshortcuts` already says it. */
function Key({ shortcut }: { shortcut?: string }) {
  return shortcut ? (
    <kbd className="review-bar__key" aria-hidden="true">
      {shortcut}
    </kbd>
  ) : null
}

/** The decisions for the selected fact, the footer of its open panel on the Facts tab:
 * Approve (the one primary), Correct and Reject at the start;
 * "N of M", Previous, Next and the shortcut list (with the switch that turns the
 * keys off) at the end. The last decision floats as a pill with **Undo** at the foot of
 * the window until the next one or until dismissed. A decision already made is not
 * offered again (it would get 409); a corrected fact offers **Use AI values**, which
 * approves the model's values. The bar adds no live region: the screen announces
 * results in its own status region (decision `raggarwal24/010`). */
export function ReviewActionBar({
  name,
  status,
  position,
  total,
  busy,
  onAction,
  onReopen,
  shortcuts,
  onShortcutsChange,
  focus,
  refused,
  undo,
}: ReviewActionBarProps) {
  const [listOpen, setListOpen] = useState(false)
  const listId = useId()
  const approveButton = useRef<HTMLButtonElement>(null)
  const correctButton = useRef<HTMLButtonElement>(null)
  const rejectButton = useRef<HTMLButtonElement>(null)
  const buttons = { approve: approveButton, correct: correctButton, reject: rejectButton }
  const keys = (action: ReviewAction) => (shortcuts ? KEY_OF[action] : undefined)
  const approveLabel = status === 'corrected' ? `Use AI values for ${name}` : `Approve ${name}`

  // A focus request waits until the button is enabled again: a disabled button cannot
  // hold focus, which is why it was lost.
  const pending = useRef<typeof focus>(null)
  useEffect(() => {
    if (focus) pending.current = focus
  }, [focus])
  useEffect(() => {
    const wanted = pending.current
    if (!wanted || busy) return
    const button = buttons[wanted.action].current ?? buttons.correct.current
    button?.focus()
    pending.current = null
  })

  return (
    <div className="review-bar" role="group" aria-label={`Review ${name}`}>
      <div className="review-bar__main">
        <div className="review-bar__actions">
          {onReopen && (
            <Button icon={RotateCcw} disabled={busy} onClick={onReopen} aria-label={`Reopen ${name}`}>
              Reopen
            </Button>
          )}
          {status !== 'approved' && (
            <Button
              ref={buttons.approve}
              variant="primary"
              icon={CircleCheck}
              disabled={busy}
              onClick={() => onAction('approve')}
              aria-label={approveLabel}
              aria-keyshortcuts={keys('approve')}
            >
              {status === 'corrected' ? 'Use AI values' : 'Approve'}
              <Key shortcut={keys('approve')} />
            </Button>
          )}
          <Button
            ref={buttons.correct}
            icon={Pencil}
            disabled={busy}
            onClick={() => onAction('correct')}
            aria-label={`Correct ${name}`}
            aria-keyshortcuts={keys('correct')}
          >
            Correct
            <Key shortcut={keys('correct')} />
          </Button>
          {status !== 'rejected' && (
            <Button
              ref={buttons.reject}
              icon={X}
              disabled={busy}
              onClick={() => onAction('reject')}
              aria-label={`Reject ${name}`}
              aria-keyshortcuts={keys('reject')}
            >
              Reject
              <Key shortcut={keys('reject')} />
            </Button>
          )}
        </div>
        <div className="review-bar__nav">
          <p className="review-bar__position">
            <span className="visually-hidden">Fact </span><span className="num">{position}</span> of <span className="num">{total}</span>
          </p>
          {/* Icon buttons: the name is "Previous" or "Next", the tip adds its key while
              the keys are on (decision ymarwaha/034). */}
          <Button
            variant="quiet"
            size="small"
            icon={ChevronUp}
            className="review-bar__icon-button has-tip"
            disabled={position <= 1}
            onClick={() => onAction('previous')}
            aria-label="Previous"
            aria-keyshortcuts={keys('previous')}
          >
            <Tip>{shortcuts ? `Previous (${KEY_OF.previous})` : 'Previous'}</Tip>
          </Button>
          <Button
            variant="quiet"
            size="small"
            icon={ChevronDown}
            className="review-bar__icon-button has-tip"
            disabled={position >= total}
            onClick={() => onAction('next')}
            aria-label="Next"
            aria-keyshortcuts={keys('next')}
          >
            <Tip>{shortcuts ? `Next (${KEY_OF.next})` : 'Next'}</Tip>
          </Button>
          <span className="review-bar__divider" aria-hidden="true" />
          {/* An icon button: its name stays "Keyboard shortcuts", shown in a Tip. */}
          <button
            type="button"
            className="review-bar__toggle has-tip"
            aria-expanded={listOpen}
            aria-controls={listId}
            onClick={() => setListOpen(!listOpen)}
          >
            <Keyboard className="review-bar__toggle-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            <span className="visually-hidden">Keyboard shortcuts</span>
            <Tip>Keyboard shortcuts</Tip>
          </button>
        </div>
      </div>
      {refused && (
        <p className="review-bar__refused" role="alert">
          <TriangleAlert className="review-bar__refused-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          {refused}
        </p>
      )}
      <div id={listId} className="review-bar__shortcuts" hidden={!listOpen}>
        <dl>
          {REVIEW_SHORTCUTS.map((shortcut) => (
            <div key={shortcut.key}>
              <dt>
                <kbd>{shortcut.key}</kbd>
              </dt>
              <dd>{shortcut.words}</dd>
            </div>
          ))}
        </dl>
        <div className="review-bar__shortcuts-foot">
          <label className="review-bar__switch">
            <input type="checkbox" checked={shortcuts} onChange={(event) => onShortcutsChange(event.target.checked)} />{' '}
            Use keyboard shortcuts
          </label>
          <p className="review-bar__shortcuts-note">Only while focus is in the fact list.</p>
        </div>
      </div>
      {undo && (
        <div className="review-bar__toast">
          <p>{undo.message}</p>
          <button type="button" className="review-bar__undo" disabled={undo.busy} onClick={undo.onUndo} aria-label={undo.label}>
            Undo
          </button>
          <button type="button" className="review-bar__dismiss has-tip" onClick={undo.onDismiss} aria-label="Dismiss this message">
            <X className="review-bar__dismiss-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            <Tip>Dismiss</Tip>
          </button>
          {undo.error && (
            <p className="review-bar__toast-error" role="alert">
              <TriangleAlert className="review-bar__refused-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              {undo.error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
