import type { ReactNode } from 'react'
import { Circle, CircleCheck, CircleDashed, LoaderCircle, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react'
import './StatusLabel.css'

/** The meaning a status's colour carries (docs/ux-redesign.md, "Colour: one meaning per hue").
 *
 * Semantic tones, each with a default icon (proposal section 2, "Icons"):
 * - `ai`: the model wrote this and nobody has confirmed it. Circle-dashed, on a dashed edge.
 * - `human`: a named person confirmed this. Circle-check.
 * - `caution`: look before you trust. Triangle-alert.
 * - `risk`: a patient could be harmed. The only red. Octagon-alert.
 * - `info`: system activity, such as a document being read. Loader-circle.
 * - `neutral`: everything else. Circle. */
export type Tone = 'ai' | 'human' | 'caution' | 'risk' | 'info' | 'neutral'

// The shapes differ as well as the colours, so a status reads without colour (WCAG 1.4.1).
const DEFAULT_ICON: Record<Tone, LucideIcon> = {
  ai: CircleDashed,
  human: CircleCheck,
  caution: TriangleAlert,
  risk: OctagonAlert,
  info: LoaderCircle,
  neutral: Circle,
}

/** A 24 px chip naming a status, such as "Pending" or "Failed". The words carry the
 * meaning, and the colour and icon only repeat it (WCAG 1.4.1), so always pass the
 * status as text. The icon is an `aria-hidden` svg before the words, so the accessible
 * name is the words alone. Pass `icon` to override the tone's default, such as `Pencil`
 * for a corrected fact, or `null` for none. The root's class is exactly
 * `status-label status-label--<tone>`, which callers and tests rely on. */
export function StatusLabel({
  tone = 'neutral',
  icon,
  children,
}: {
  tone?: Tone
  icon?: LucideIcon | null
  children: ReactNode
}) {
  const Icon = icon === undefined ? DEFAULT_ICON[tone] : icon
  return (
    <span className={`status-label status-label--${tone}`}>
      {Icon && <Icon className="status-label__icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />}
      {children}
    </span>
  )
}
