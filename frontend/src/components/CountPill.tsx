import type { Tone } from './StatusLabel'

/** A solid, rounded count with its unit in hidden text, such as a tab's "4" read as
 * "4 to review" (decision ymarwaha/034). The tone's tint fills it; it has no edge and no
 * icon, unlike `StatusLabel`, because it is read beside words (the tab's label) that
 * already say what it counts. A short status in words, such as a summary's "Out of
 * date", may take its place with no `unit`. The root's class is
 * `count-pill count-pill--<tone>`. */
export function CountPill({ count, unit, tone = 'neutral' }: { count: number | string; unit?: string; tone?: Tone }) {
  return (
    <span className={`count-pill count-pill--${tone}`}>
      {count}
      {unit && <span className="visually-hidden"> {unit}</span>}
    </span>
  )
}
