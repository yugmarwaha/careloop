import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { NavLink } from 'react-router'

export interface Tab {
  to: string
  label: string
  /** An `aria-hidden` icon before the label, which stays visible beside it: an icon
   * alone would not say which tab is which (decision ymarwaha/034). */
  icon?: LucideIcon
  /** Shown after the label and part of the link's name, for example a count such as
   * `<CountPill count={4} unit="to review" tone="ai" />`, which a screen reader reads as
   * "Facts 4 to review". */
  badge?: ReactNode
}

/** Links between the views of one thing, such as a patient's Documents, Facts and
 * Summary. Each tab is a link to its own route, so the browser's back button and
 * bookmarks work; the current one gets `aria-current="page"` from `NavLink`. */
export function TabNav({ label, tabs }: { label: string; tabs: Tab[] }) {
  return (
    <nav className="tab-nav" aria-label={label}>
      {tabs.map((tab) => (
        <NavLink key={tab.to} to={tab.to} end className="tab-nav__tab">
          {tab.icon && <tab.icon className="tab-nav__icon" aria-hidden="true" focusable="false" size={18} />}
          {tab.label}
          {tab.badge && <> {tab.badge}</>}
        </NavLink>
      ))}
    </nav>
  )
}
