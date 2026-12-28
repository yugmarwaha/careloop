import {
  Check, X, ChevronDown, ChevronsLeft, CircleUser, FileText, HeartPulse, History as HistoryIcon, House, MessageSquare, UserCog,
  Users, type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useMatch, useNavigate } from 'react-router'
import { AccountMenu } from './AccountMenu'
import type { Role } from './api/client'
import { useAuth } from './auth/context'
import { BrandMark, Tip } from './components'
import { usePreferences, type Messages } from './preferences/context'
import { RailPatients } from './RailPatients'
import { RailResizer } from './RailResizer'

type MessageKey = { [K in keyof Messages]: Messages[K] extends string ? K : never }[keyof Messages]

interface RailLink {
  to: string
  label: MessageKey
  icon: LucideIcon
  /** Lists the user's assigned patients under the link in the wide rail (decision
   * ymarwaha/033). */
  patients?: true
  /** Current only on this exact path, for a link whose path starts its siblings'. */
  end?: boolean
}

/** Where each role can go from the rail, as keys into the messages. A new top-level
 * screen adds one entry here (and its route in routes.tsx). */
// Every role's own account page, last in each rail.
const ACCOUNT: RailLink = { to: '/account', label: 'navAccount', icon: CircleUser }

const RAIL_LINKS: Record<Role, readonly RailLink[]> = {
  nurse: [{ to: '/patients', label: 'navPatients', icon: Users, patients: true }, ACCOUNT],
  clinician: [{ to: '/patients', label: 'navPatients', icon: Users, patients: true }, ACCOUNT],
  admin: [{ to: '/admin', label: 'navUsers', icon: UserCog }, ACCOUNT],
  // The patient portal (decision raggarwal24/015); its pages are in pages/portal/.
  patient: [
    { to: '/portal', label: 'navHome', icon: House, end: true },
    { to: '/portal/health', label: 'navMyHealth', icon: HeartPulse },
    { to: '/portal/documents', label: 'navDocuments', icon: FileText },
    { to: '/portal/history', label: 'navHistory', icon: HistoryIcon },
    { to: '/portal/messages', label: 'navMessages', icon: MessageSquare },
    ACCOUNT,
  ],
}

// The frame around every screen (decision ymarwaha/040): a skip link (WCAG 2.4.1), the
// navy sidebar down the left when signed in (the brand and the Sidebar toggle at its
// top, then the links), then the content column: a slim top bar (the only banner)
// holding the account button, whose panel has the language, the appearance and Log out
// (AccountMenu.tsx), and the one <main>. Signed out there is no sidebar, and the bar
// holds the brand over the sign-in screen. The skip link stays the first link and moves
// focus to <main>, which is why <main> takes tabIndex -1.
// The sidebar and top bar use no <ul>/<li>: screens' tests count every list item on the page.
export default function Layout() {
  const { session, logOut, dismissSignIn } = useAuth()
  const { rail, setRail, railWidth, text } = usePreferences()
  const [resizing, setResizing] = useState(false)
  const navId = useId()
  const navigate = useNavigate()
  const onSignIn = useMatch('/sign-in') !== null
  const user = session.status === 'signed-in' && !onSignIn ? session.user : null
  const showSignIn = !onSignIn && session.status === 'signed-in' && session.justSignedIn
  const dismissButton = useRef<HTMLButtonElement>(null)
  const main = useRef<HTMLElement>(null)
  const closeToast = useCallback(() => {
    if (dismissButton.current === document.activeElement) main.current?.focus({ preventScroll: true })
    dismissSignIn()
  }, [dismissSignIn])

  useEffect(() => {
    if (!showSignIn) return
    const timer = window.setTimeout(closeToast, 3000)
    return () => window.clearTimeout(timer)
  }, [showSignIn, closeToast])

  const shellClass = [
    'app-shell',
    user && 'app-shell--with-rail',
    user && rail === 'expanded' && 'app-shell--rail-expanded',
    resizing && 'app-shell--rail-resizing',
    onSignIn && 'app-shell--sign-in',
  ]
    .filter(Boolean)
    .join(' ')

  async function logOutAndLeave() {
    await logOut().catch(() => undefined) // signed out here even if the server is down
    navigate('/sign-in', { replace: true })
  }

  return (
    // The dragged width feeds the one custom property the rail's column, its words and
    // its shadow already read (index.css).
    <div className={shellClass} style={{ '--rail-width-expanded': `${railWidth}px` } as CSSProperties}>
      <a className="skip-link" href="#main">
        {text.skipLink}
      </a>
        <span className="visually-hidden" aria-live="polite" aria-atomic="true">
          {showSignIn && user && `${text.signedInAs} ${user.full_name}`}
        </span>
      {user && (
        // The rail (decisions ymarwaha/032, ymarwaha/035): the brand and the Sidebar
        // toggle at the top (side by side when expanded, the toggle under the mark when
        // collapsed), then the links: icons with a tip when collapsed, icon and words
        // when expanded. Each link's words are always in it, hidden visually when
        // collapsed, so its name never changes. The toggle sits outside the <nav> it
        // widens. Expanded, staff
        // also see their assigned patients, with a search, under Patients (decision
        // ymarwaha/033).
        <div className="app-rail">
          <div className="app-rail__top">
            <Brand className="app-rail__brand" />
            {/* Icon only in both widths: the hidden words are its one name, the tip shows
                them on hover and focus. */}
            <button
              type="button"
              className="app-rail__toggle has-tip"
              aria-expanded={rail === 'expanded'}
              aria-controls={navId}
              onClick={() => setRail(rail === 'expanded' ? 'collapsed' : 'expanded')}
            >
              {/* One chevron pair that turns half a circle between widths, so the
                  button reads as the same control pointing where the rail will go. */}
              <ChevronsLeft className="app-rail__toggle-icon" aria-hidden="true" size={18} />
              <span className="visually-hidden">{text.railToggle}</span>
              <Tip placement="side">{text.railToggle}</Tip>
            </button>
          </div>
          <nav id={navId} aria-label={text.mainNav} className="app-rail__nav">
            {RAIL_LINKS[user.role].map((link) => {
              const Icon = link.icon
              const item = (
                <NavLink key={link.to} to={link.to} end={link.end} className="app-rail__item">
                  <Icon aria-hidden="true" size={20} />
                  <span className="app-rail__label">{text[link.label]}</span>
                  <Tip placement="side">{text[link.label]}</Tip>
                </NavLink>
              )
              // The patient list needs the words' width: as icons the rail keeps the link alone.
              return link.patients && rail === 'expanded' ? (
                <RailPatientsGroup key={link.to}>{item}</RailPatientsGroup>
              ) : (
                item
              )
            })}
          </nav>
          <RailResizer onDragging={setResizing} />
        </div>
      )}
        {!onSignIn && (
          <header className="app-header">
            {showSignIn && (
              <div className="sign-in-toast">
                <Check aria-hidden="true" size={20} strokeWidth={3} />
                <span>{text.signedIn}</span>
                <button ref={dismissButton} type="button" aria-label={text.dismissNotification} onClick={closeToast}>
                  <X aria-hidden="true" size={16} />
                </button>
              </div>
            )}
            {user ? (
              <div className="app-header__user">
                <AccountMenu user={user} onLogOut={logOutAndLeave} />
              </div>
            ) : (
              <Brand className="app-header__brand" />
            )}
          </header>
        )}
        <main ref={main} id="main" tabIndex={-1}>
          <Outlet />
        </main>
    </div>
  )
}

/** The CareLoop brand: the ring-and-heartbeat mark, then "Care" and "Loop" (decision
 * ymarwaha/030). The two halves are separate spans for colour. Some accessibility
 * engines put a space between them ("Care Loop"), so the label pins the name to
 * "CareLoop". In the collapsed rail index.css hides the words, leaving the mark. */
function Brand({ className }: { className: string }) {
  return (
    <Link to="/" className={`app-brand ${className}`} aria-label="CareLoop">
      <BrandMark className="app-brand__mark" />
      <span className="app-brand__word">
        <span className="app-brand__word-care">Care</span>
        <span className="app-brand__word-loop">Loop</span>
      </span>
    </Link>
  )
}

/** A rail link with the user's assigned patients under it, folded or shown by a chevron
 * beside the link (decision ymarwaha/033). The chevron is a disclosure, like the Sidebar
 * toggle: one name, `aria-expanded` for the state, `aria-controls` on the list, which is
 * always in the page and `hidden` while folded. It sits beside the link, not in it, since
 * a button inside a link is not allowed. The choice is the `railPatients` preference.
 * The list's names load only while it shows (`RailPatients`). Under 768 px, where the
 * rail is a row, index.css hides the chevron and the list. */
function RailPatientsGroup({ children }: { children: ReactNode }) {
  const { railPatients, setRailPatients, text } = usePreferences()
  const listId = useId()
  const open = railPatients === 'open'
  return (
    <div className="app-rail__group">
      <div className="app-rail__row">
        {children}
        <button
          type="button"
          className="app-rail__disclosure"
          aria-label={text.railPatients}
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setRailPatients(open ? 'closed' : 'open')}
        >
          <ChevronDown aria-hidden="true" size={16} />
        </button>
      </div>
      <div id={listId} role="group" aria-label={text.railPatients} className="app-rail__patients" hidden={!open}>
        {open && <RailPatients />}
      </div>
    </div>
  )
}
