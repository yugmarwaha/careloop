import { useId, type ReactNode } from 'react'

/** A portal section: a white card whose header row holds its title and, on the right,
 * an optional `aside` (a count, a short status). It is a named region, so a screen
 * reader can jump to "Allergies" or "Medicines"; tests find sections that way. */
export function PortalCard({ title, aside, children, className }: {
  title: string
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  const headingId = useId()
  return (
    <section className={['card', 'portal-card', className].filter(Boolean).join(' ')} aria-labelledby={headingId}>
      <div className="portal-card__header">
        <h2 id={headingId}>{title}</h2>
        {aside}
      </div>
      <div className="portal-card__body">{children}</div>
    </section>
  )
}
