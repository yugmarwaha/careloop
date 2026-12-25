import { useId } from 'react'

export interface BrandMarkProps {
  /** Sizes and places the mark. */
  className?: string
}

/** The CareLoop mark (decision ymarwaha/040): a rounded tile in a blue-to-teal gradient
 * with one heartbeat that runs across it and closes into a loop, the record that comes
 * back to its source. Drawn in code so it stays sharp at any size. Always `aria-hidden`:
 * the word "CareLoop" or the page's heading names it. The gradient id comes from
 * `useId`, so two copies on one page never share one. `public/favicon.svg` draws the
 * same paths: change both together. */
export function BrandMark({ className }: BrandMarkProps) {
  // useId's colons are legal in an id but not safe inside url(#...) everywhere.
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <svg
      className={className ? `brand-mark ${className}` : 'brand-mark'}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={`bm-fill-${id}`} x1="2" y1="30" x2="30" y2="2" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#1f5bd6" />
          <stop offset="1" stopColor="#2bb8b0" />
        </linearGradient>
        <linearGradient id={`bm-shine-${id}`} x1="16" y1="0" x2="16" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.22" />
          <stop offset="0.55" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect className="brand-mark__tile" x="1" y="1" width="30" height="30" rx="8.5" fill={`url(#bm-fill-${id})`} />
      <rect x="1" y="1" width="30" height="30" rx="8.5" fill={`url(#bm-shine-${id})`} />
      {/* The beat, then up and round into the loop that closes on itself. */}
      <path
        className="brand-mark__beat"
        d="M5 17.5h4.2l2.1-5.2 3.4 9.4 2.6-7.1 1.6 2.9h2.1a4.4 4.4 0 1 0-4.4-4.4"
        fill="none"
        stroke="#ffffff"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle className="brand-mark__dot" cx="21.9" cy="17.5" r="1.6" fill="#ffffff" />
    </svg>
  )
}
