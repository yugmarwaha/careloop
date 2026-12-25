import { useEffect, useState, type ReactNode } from 'react'
import { Button } from './Button'
import { EmptyArt, type EmptyArtKind } from './EmptyArt'
import { Notice } from './Notice'
import { useText } from '../preferences/context'

/** How long a load must take before its skeleton shows. A load faster than this never
 * flashes a placeholder (docs/ux-redesign.md, StateMessage). */
export const SKELETON_DELAY_MS = 300

export type StateMessageProps =
  | {
      variant: 'loading'
      /** What a screen reader hears, such as "Loading facts". Always in the page, even
       * while the skeleton is still hidden. */
      label: string
      /** How many placeholder rows to draw. */
      rows?: number
    }
  | {
      variant: 'empty'
      /** Names what is missing, such as "No documents yet". */
      title: string
      /** One sentence: why it is empty, or what to do. */
      children?: ReactNode
      /** The next step, such as a link or a Button. Leave out when there is none. */
      action?: ReactNode
      /** A small code-drawn picture above the title. Leave out for an inline empty state. */
      art?: EmptyArtKind
    }
  | {
      variant: 'error'
      /** What went wrong, in words the user can act on. */
      children: ReactNode
      /** Called by **Try again**. */
      onRetry: () => void
    }

/** The three states of a screen that is not showing its content: loading, empty and
 * failed. One component, so every screen words and announces them the same way.
 *
 * Loading is a `role="status"` region with `aria-busy`, holding hidden text and, after
 * 300 ms, skeleton rows that are hidden from screen readers. Empty is plain content
 * with no role: it is what the page says, not news. Error is a `Notice` (announced at
 * once) with a **Try again** button. */
export function StateMessage(props: StateMessageProps) {
  if (props.variant === 'loading') return <Loading label={props.label} rows={props.rows ?? 3} />
  if (props.variant === 'empty') {
    return (
      <div className={props.art ? 'state-message state-message--art' : 'state-message'}>
        {props.art && <EmptyArt kind={props.art} />}
        <p className="state-message__title">{props.title}</p>
        {props.children && <p className="state-message__text">{props.children}</p>}
        {props.action && <div className="state-message__action">{props.action}</div>}
      </div>
    )
  }
  return <ErrorMessage onRetry={props.onRetry}>{props.children}</ErrorMessage>
}

/** The error, with **Try again** in the chosen language. Its own component so the hook
 * runs on every render of it, which `StateMessage`'s early returns would not allow. */
function ErrorMessage({ onRetry, children }: { onRetry: () => void; children: ReactNode }) {
  const text = useText()
  return (
    <Notice tone="error">
      <p className="state-message__text">{children}</p>
      <Button size="small" onClick={onRetry}>
        {text.tryAgain}
      </Button>
    </Notice>
  )
}

function Loading({ label, rows }: { label: string; rows: number }) {
  const [showSkeleton, setShowSkeleton] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div role="status" aria-busy="true" className="state-message">
      <span className="visually-hidden">{label}</span>
      {showSkeleton && (
        <div className="state-message__skeleton" aria-hidden="true">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="state-message__row" />
          ))}
        </div>
      )}
    </div>
  )
}
