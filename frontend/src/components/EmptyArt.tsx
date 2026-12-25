import type { ReactElement } from 'react'

/** What an empty state is about, which picks its picture. */
export type EmptyArtKind = 'documents' | 'facts' | 'conflicts' | 'timeline' | 'summary' | 'patients' | 'search' | 'messages' | 'done'

/** A small illustration for an empty state, drawn in code (decision ymarwaha/040): a
 * soft tinted disc behind one or two flat objects in the app's own shapes (a page, a
 * fact row, a pair of sources). Colours come from classes in components.css that read
 * the tokens, so each picture follows the theme. Always `aria-hidden`: the state's
 * title says what it means. */
export function EmptyArt({ kind, className }: { kind: EmptyArtKind; className?: string }) {
  return (
    <svg
      className={className ? `empty-art ${className}` : 'empty-art'}
      viewBox="0 0 120 96"
      aria-hidden="true"
      focusable="false"
    >
      <circle className="ea-halo" cx="60" cy="48" r="44" />
      {PICTURES[kind]}
    </svg>
  )
}

/** A page with lines, at x, y. */
function Sheet({ x, y, w = 44, h = 56, lines = 4, highlight }: { x: number; y: number; w?: number; h?: number; lines?: number; highlight?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect className="ea-sheet" width={w} height={h} rx="6" />
      <rect className="ea-ink" x="7" y="8" width={w * 0.45} height="4" rx="2" />
      {Array.from({ length: lines }, (_, i) => (
        <rect
          key={i}
          className={i === highlight ? 'ea-mark' : 'ea-line'}
          x="7"
          y={18 + i * 8}
          width={(w - 14) * (i % 2 ? 0.7 : 0.95)}
          height="4"
          rx="2"
        />
      ))}
    </g>
  )
}

/** A fact row: a status dot and two lines. */
function Row({ x, y, w = 64, tone = 'ea-accent' }: { x: number; y: number; w?: number; tone?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect className="ea-sheet" width={w} height="18" rx="5" />
      <circle className={tone} cx="10" cy="9" r="3.5" />
      <rect className="ea-ink" x="18" y="5" width={w * 0.42} height="3.5" rx="1.75" />
      <rect className="ea-line" x="18" y="11" width={w * 0.6} height="3" rx="1.5" />
    </g>
  )
}

function Check({ x, y, r = 10 }: { x: number; y: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle className="ea-ok-bg" r={r} />
      <path className="ea-ok" d={`M${-r * 0.42} 0l${r * 0.3} ${r * 0.3} ${r * 0.55}-${r * 0.6}`} />
    </g>
  )
}

const PICTURES: Record<EmptyArtKind, ReactElement> = {
  documents: (
    <>
      <Sheet x={30} y={24} lines={4} />
      <Sheet x={46} y={16} lines={4} />
      <g transform="translate(78 60)">
        <circle className="ea-accent" r="11" />
        <path className="ea-on-accent" d="M0 5V-5M-4.5 -0.5L0 -5l4.5 4.5" />
      </g>
    </>
  ),
  facts: (
    <>
      <Row x={24} y={22} w={72} tone="ea-ai" />
      <Row x={24} y={44} w={72} tone="ea-ai" />
      <Row x={24} y={66} w={56} tone="ea-ai" />
    </>
  ),
  conflicts: (
    <>
      <Sheet x={20} y={22} w={36} h={48} lines={3} highlight={1} />
      <Sheet x={64} y={22} w={36} h={48} lines={3} highlight={1} />
      <path className="ea-dash" d="M48 41 C 56 32, 64 32, 72 41" />
      <Check x={60} y={74} r={9} />
    </>
  ),
  timeline: (
    <>
      <path className="ea-rule" d="M34 18V80" />
      {[24, 46, 68].map((y, i) => (
        <g key={y}>
          <circle className={i === 0 ? 'ea-accent' : 'ea-dot'} cx="34" cy={y} r="4" />
          <rect className="ea-sheet" x="44" y={y - 8} width="46" height="16" rx="4" />
          <rect className="ea-line" x="50" y={y - 2} width="30" height="4" rx="2" />
        </g>
      ))}
    </>
  ),
  summary: (
    <>
      <Sheet x={36} y={16} w={48} h={62} lines={5} />
      <g transform="translate(82 66)">
        <circle className="ea-ai-bg" r="11" />
        <path className="ea-ai-stroke" d="M0 -6l1.6 4.4L6 0l-4.4 1.6L0 6l-1.6-4.4L-6 0l4.4-1.6z" />
      </g>
    </>
  ),
  patients: (
    <>
      <g transform="translate(60 40)">
        <circle className="ea-sheet" r="16" />
        <circle className="ea-ink-soft" cy="-4" r="6" />
        <path className="ea-ink-soft" d="M-10 11a10 8 0 0 1 20 0z" />
      </g>
      <Row x={28} y={64} w={64} />
    </>
  ),
  search: (
    <>
      <Sheet x={28} y={18} lines={4} />
      <g transform="translate(74 56)">
        <circle className="ea-lens" r="13" />
        <path className="ea-rule-strong" d="M9.5 9.5l9 9" />
      </g>
    </>
  ),
  messages: (
    <>
      <rect className="ea-sheet" x="22" y="24" width="56" height="30" rx="8" />
      <rect className="ea-line" x="30" y="33" width="36" height="4" rx="2" />
      <rect className="ea-line" x="30" y="41" width="24" height="4" rx="2" />
      <rect className="ea-tint" x="46" y="50" width="52" height="26" rx="8" />
      <rect className="ea-accent-soft" x="54" y="58" width="32" height="4" rx="2" />
      <rect className="ea-accent-soft" x="54" y="66" width="20" height="4" rx="2" />
    </>
  ),
  done: (
    <>
      <Check x={60} y={48} r={22} />
    </>
  ),
}
