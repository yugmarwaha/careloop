import type { ReactNode } from 'react'
import { CircleAlert, Info, TriangleAlert, type LucideIcon } from 'lucide-react'

export interface NoticeProps {
  /** `error` for something that failed, `warn` for something the user should act on,
   * such as an out-of-date summary, `info` for everything else. */
  tone?: 'info' | 'warn' | 'error'
  /** False for a notice placed inside a status region that is on the page from the
   * start, which announces it; the notice then has no role of its own, so it is not
   * read twice. */
  live?: boolean
  /** Overrides the tone's icon, such as `LoaderCircle` while something is being
   * written. Always `aria-hidden`: the words carry the meaning. */
  icon?: LucideIcon
  children: ReactNode
}

const ICON = { info: Info, warn: TriangleAlert, error: CircleAlert }

/** A slim message across the column: an icon, then the words, on a tint with a 4 px
 * edge. An error is announced at once (`role="alert"`); the others are announced
 * politely when they appear (`role="status"`).
 *
 * Errors and warnings use the amber caution colours, not red: red means a patient could
 * be harmed (an allergy, a high-risk conflict), and a failed request is not that. The
 * icon tells an error (circle) from a warning (triangle). */
export function Notice({ tone = 'info', live = true, icon, children }: NoticeProps) {
  const role = !live ? undefined : tone === 'error' ? 'alert' : 'status'
  const Icon = icon ?? ICON[tone]
  return (
    <div className={`notice notice--${tone}`} role={role}>
      <Icon className="notice__icon" aria-hidden="true" focusable="false" size={20} />
      <div className="notice__body">{children}</div>
    </div>
  )
}
