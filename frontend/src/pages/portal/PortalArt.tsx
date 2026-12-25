/** Home's illustration, drawn in code (decision ymarwaha/040): the patient's record as a
 * card with a heart on it, a pulse line running through, and the green check of a
 * clinician's review on the record's corner. Colours come from the `.pa-*` classes in
 * portal.css, which read the tokens, so it follows the theme. Decorative and
 * `aria-hidden`: the heading beside it says what the page is. */
export function PortalArt({ className }: { className?: string }) {
  return (
    <svg
      className={className ? `portal-art ${className}` : 'portal-art'}
      viewBox="0 0 240 160"
      aria-hidden="true"
      focusable="false"
    >
      {/* Two soft discs behind it all, and a scatter of dots for depth. */}
      <circle className="pa-halo" cx="132" cy="80" r="70" />
      <circle className="pa-halo-soft" cx="196" cy="42" r="26" />
      {[
        [36, 40], [50, 122], [214, 120], [226, 84], [88, 18],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} className="pa-dot" cx={x} cy={y} r="2.5" />
      ))}

      {/* The pulse line, behind the record. */}
      <path
        className="pa-pulse"
        d="M14 96H70l8-18 10 34 10-48 10 40 6-8h126"
      />

      {/* The record: a card with a header band, a heart and three lines. */}
      <g transform="translate(94 30)">
        <rect className="pa-shadow" x="3" y="5" width="84" height="104" rx="10" />
        <rect className="pa-sheet" width="84" height="104" rx="10" />
        <path className="pa-band" d="M10 0h64a10 10 0 0 1 10 10v12H0V10A10 10 0 0 1 10 0z" />
        <path
          className="pa-heart"
          d="M42 61c-1-1-14-9-14-18a7.5 7.5 0 0 1 14-3.8A7.5 7.5 0 0 1 56 43c0 9-13 17-14 18z"
        />
        <rect className="pa-line" x="14" y="74" width="56" height="5" rx="2.5" />
        <rect className="pa-line" x="14" y="85" width="40" height="5" rx="2.5" />
        <rect className="pa-line-soft" x="14" y="96" width="48" height="4" rx="2" />
        <circle className="pa-on-band" cx="14" cy="11" r="3" />
        <rect className="pa-on-band" x="22" y="9" width="28" height="4" rx="2" />
      </g>

      {/* A clinician's check on the record's corner. */}
      <g transform="translate(180 124)">
        <circle className="pa-ok-ring" r="17" />
        <circle className="pa-ok-bg" r="13" />
        <path className="pa-ok" d="M-5.5 0.5l3.8 3.8L5.8 -3.8" />
      </g>
    </svg>
  )
}
