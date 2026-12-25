import { useId } from 'react'

/** The sign-in screen's illustration, drawn in code (decision ymarwaha/040): a navy
 * field over a faint ECG grid, a source document whose highlighted line is traced along
 * a curve to a verified fact, and one heartbeat across the top, like a monitor. It is the
 * product's idea in one picture: every fact goes back to the line it came from.
 * Decorative and `aria-hidden`; it scales to its box with `slice`, so the left side,
 * where the words sit, may crop while the document and the fact stay in view. */
export function SignInArt({ className }: { className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const g = (name: string) => `${name}-${id}`
  return (
    <svg className={className} viewBox="0 0 900 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={g('glow')} cx="78%" cy="22%" r="70%">
          <stop offset="0" stopColor="#1f5bd6" stopOpacity="0.55" />
          <stop offset="0.55" stopColor="#12264d" stopOpacity="0.25" />
          <stop offset="1" stopColor="#0b1426" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={g('glow2')} cx="10%" cy="100%" r="60%">
          <stop offset="0" stopColor="#2bb8b0" stopOpacity="0.28" />
          <stop offset="1" stopColor="#0b1426" stopOpacity="0" />
        </radialGradient>
        <pattern id={g('fine')} width="12" height="12" patternUnits="userSpaceOnUse">
          <path d="M12 0H0V12" fill="none" stroke="#ffffff" strokeOpacity="0.035" />
        </pattern>
        <pattern id={g('grid')} width="60" height="60" patternUnits="userSpaceOnUse">
          <rect width="60" height="60" fill={`url(#${g('fine')})`} />
          <path d="M60 0H0V60" fill="none" stroke="#ffffff" strokeOpacity="0.07" />
        </pattern>
        <linearGradient id={g('fade')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="0.75" stopColor="#ffffff" stopOpacity="0.6" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <mask id={g('mask')}>
          <rect width="900" height="900" fill={`url(#${g('fade')})`} />
        </mask>
        <linearGradient id={g('trace')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4fd8cb" stopOpacity="0" />
          <stop offset="0.35" stopColor="#4fd8cb" stopOpacity="0.9" />
          <stop offset="1" stopColor="#7aa7ff" stopOpacity="0.9" />
        </linearGradient>
        <linearGradient id={g('link')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4fd8cb" />
          <stop offset="1" stopColor="#7aa7ff" />
        </linearGradient>
        <linearGradient id={g('sheet')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.12" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.04" />
        </linearGradient>
        <filter id={g('soft')} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="18" />
        </filter>
      </defs>

      <rect width="900" height="900" fill="#0b1426" />
      <rect width="900" height="900" fill={`url(#${g('grid')})`} mask={`url(#${g('mask')})`} />
      <rect width="900" height="900" fill={`url(#${g('glow')})`} />
      <rect width="900" height="900" fill={`url(#${g('glow2')})`} />

      {/* Orbits: the loop, faint, around the fact. */}
      <g fill="none" stroke="#ffffff" strokeOpacity="0.07">
        <circle cx="660" cy="300" r="150" />
        <circle cx="660" cy="300" r="230" strokeDasharray="2 8" />
        <circle cx="660" cy="300" r="320" />
      </g>

      {/* The source document. */}
      <g transform="translate(470 140) rotate(-6)">
        <rect x="0" y="0" width="210" height="270" rx="14" fill={`url(#${g('sheet')})`} stroke="#ffffff" strokeOpacity="0.16" />
        <rect x="22" y="24" width="90" height="10" rx="5" fill="#ffffff" fillOpacity="0.5" />
        <rect x="22" y="44" width="60" height="7" rx="3.5" fill="#ffffff" fillOpacity="0.22" />
        {[78, 98, 118].map((y) => (
          <rect key={y} x="22" y={y} width={y === 98 ? 150 : 166} height="7" rx="3.5" fill="#ffffff" fillOpacity="0.16" />
        ))}
        {/* The quoted line, highlighted. */}
        <rect x="16" y="140" width="178" height="24" rx="6" fill="#ffd84d" fillOpacity="0.18" stroke="#ffd84d" strokeOpacity="0.55" />
        <rect x="24" y="148" width="120" height="8" rx="4" fill="#ffe58a" fillOpacity="0.85" />
        {[182, 202, 222, 242].map((y, i) => (
          <rect key={y} x="22" y={y} width={[160, 132, 166, 98][i]} height="7" rx="3.5" fill="#ffffff" fillOpacity="0.14" />
        ))}
      </g>

      {/* The trace from the line to the fact. */}
      <path
        className="sign-in__art-link"
        d="M640 288 C 720 320, 720 390, 650 440"
        fill="none"
        stroke={`url(#${g('link')})`}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="4 7"
      />
      <circle cx="640" cy="288" r="5" fill="#ffd84d" />

      {/* The verified fact. */}
      <g transform="translate(470 440)">
        <rect x="-6" y="-6" width="300" height="124" rx="20" fill="#4fd8cb" fillOpacity="0.12" filter={`url(#${g('soft')})`} />
        <rect x="0" y="0" width="288" height="112" rx="16" fill="#ffffff" />
        <rect x="20" y="20" width="62" height="18" rx="9" fill="#eef3fe" />
        <rect x="28" y="26" width="46" height="6" rx="3" fill="#1f5bd6" fillOpacity="0.7" />
        <rect x="20" y="50" width="150" height="12" rx="6" fill="#0f1728" />
        <rect x="20" y="74" width="104" height="8" rx="4" fill="#5d6779" fillOpacity="0.55" />
        <rect x="134" y="74" width="54" height="8" rx="4" fill="#5d6779" fillOpacity="0.3" />
        <circle cx="250" cy="56" r="18" fill="#ebf8f1" />
        <path d="M241 56.5l6 6 11.5-12" fill="none" stroke="#0a7041" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* A second, waiting fact, AI-suggested: dashed. */}
      <g transform="translate(560 580)" opacity="0.6">
        <rect x="0" y="0" width="238" height="64" rx="14" fill="none" stroke="#c0aeff" strokeOpacity="0.6" strokeDasharray="5 5" />
        <rect x="18" y="18" width="110" height="9" rx="4.5" fill="#ffffff" fillOpacity="0.45" />
        <rect x="18" y="36" width="70" height="7" rx="3.5" fill="#ffffff" fillOpacity="0.2" />
        <circle cx="206" cy="32" r="11" fill="none" stroke="#c0aeff" strokeOpacity="0.8" strokeDasharray="3 3" strokeWidth="2" />
      </g>

      {/* The heartbeat across the top. */}
      <path
        className="sign-in__art-trace"
        d="M0 118 H 190 l 14 -18 l 16 40 l 20 -70 l 18 64 l 12 -16 H 420 l 10 -10 l 12 20 l 10 -10 H 900"
        fill="none"
        stroke={`url(#${g('trace')})`}
        strokeWidth="2.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        pathLength={1}
      />
    </svg>
  )
}
