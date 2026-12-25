import { useId, type ReactNode } from 'react'

/** A white panel. With a `title`, it is a named region that screen-reader users can
 * jump to; pass `flush` for a table that runs to the card's edges. */
export function Card({
  title,
  flush = false,
  children,
}: {
  title?: string
  flush?: boolean
  children: ReactNode
}) {
  const headingId = useId()
  return (
    <section
      className={flush ? 'card card--flush' : 'card'}
      aria-labelledby={title ? headingId : undefined}
    >
      {title && <h2 id={headingId}>{title}</h2>}
      {children}
    </section>
  )
}
