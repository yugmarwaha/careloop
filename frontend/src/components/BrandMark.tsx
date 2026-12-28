export interface BrandMarkProps {
  /** Sizes and places the mark. */
  className?: string
}

/** The CareLoop cross, named by the adjacent wordmark or heading.
 * Keep these paths in sync with public/favicon.svg. */
export function BrandMark({ className }: BrandMarkProps) {
  return (
    <svg
      className={className ? `brand-mark ${className}` : 'brand-mark'}
      viewBox="0 0 128 128"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#0d5bd7"
        d="M58 4h14a15 15 0 0 1 15 15v11c0 12-8 20-21 25-17 6-30 11-33 30H18A15 15 0 0 1 3 70V55a15 15 0 0 1 15-15h21a4 4 0 0 0 4-4V19A15 15 0 0 1 58 4Z"
      />
      <path
        fill="#00b8a4"
        d="M95 40h15a15 15 0 0 1 15 15v15a15 15 0 0 1-15 15H91a4 4 0 0 0-4 4v20a15 15 0 0 1-15 15H57a15 15 0 0 1-15-15V96c0-12 8-21 22-26 17-6 29-13 31-30Z"
      />
    </svg>
  )
}
