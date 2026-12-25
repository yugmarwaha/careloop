import type { ReactNode } from 'react'

export interface TipProps {
  children: ReactNode
  /** Where the bubble sits: under the element, right-aligned to it (`below`, the
   * default, so the last button in a bar stays in the window), under it from its left
   * edge (`start`), or to its right, centred on it (`side`, for the rail). */
  placement?: 'below' | 'start' | 'side'
  /** The tip's words are also the element's name, for an icon that labels a value and
   * has no other text (the patient header's Born, Sex and MRN). The words are then
   * hidden as `.visually-hidden` hides them, not `aria-hidden`, so screen readers and
   * the text content keep them. Leave out when the element already has a name, such as
   * an icon button's hidden label: a second copy would be read twice. */
  names?: boolean
}

/** The words of an icon, shown in a small white bubble on hover and keyboard focus
 * (decisions ymarwaha/031, ymarwaha/034). The one tooltip of the app: the shell's icon
 * buttons, the rail's icons and the workspace's icons all use it.
 *
 * Its parent shows it: give the parent the `has-tip` class (it becomes the bubble's
 * positioning box), or a rule of its own as the collapsed rail has. The bubble never
 * takes the pointer, so it never hides what it describes from a click. Touch screens
 * have no hover, so an icon whose meaning matters must also be clear without the tip. */
export function Tip({ children, placement = 'below', names = false }: TipProps) {
  const className = ['tip', placement !== 'below' && `tip--${placement}`, names && 'tip--names']
    .filter(Boolean)
    .join(' ')
  return (
    <span className={className} aria-hidden={names ? undefined : true}>
      {children}
    </span>
  )
}
