import { useId } from 'react'

export interface BrandMarkProps {
  /** Sizes and places the mark; its colours come from the `--brand-mark-*` custom
   * properties, which a light surface overrides (the sign-in card does). */
  className?: string
}

/** The CareLoop mark (decision ymarwaha/030): a ring, open at the top, that fades the
 * way it runs and closes on a dot, around one heartbeat. The loop is the care that
 * comes back round; the beat is the patient. Always `aria-hidden`: the word "CareLoop"
 * or the page's heading names it. The top bar and the sign-in card both draw it, so the
 * gradient's id comes from `useId` and two copies never share one. The browser icon,
 * `public/favicon.png`, is rendered from these paths: render it again when they change
 * (decision raggarwal24/019). */
export function BrandMark({ className }: BrandMarkProps) {
  // useId's colons are legal in an id but not safe inside url(#...) everywhere.
  const gradient = `brand-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg
      className={className ? `brand-mark ${className}` : 'brand-mark'}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradient} x1="4" y1="16" x2="28" y2="16" gradientUnits="userSpaceOnUse">
          <stop className="brand-mark__from" offset="0" />
          <stop className="brand-mark__to" offset="1" />
        </linearGradient>
      </defs>
      {/* From the top left, down and round the long way to the top right. */}
      <path className="brand-mark__ring" d="M10.93 5.12A12 12 0 1 0 21.07 5.12" stroke={`url(#${gradient})`} />
      <circle className="brand-mark__dot" cx="21.07" cy="5.12" r="2.4" />
      <path className="brand-mark__beat" d="M8.5 17h3.5l2-4.5 3.5 8.5 2-4h4" />
    </svg>
  )
}
