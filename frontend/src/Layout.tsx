import {
  Bookmark, Check, FlaskConical, Inbox, PanelLeft, Files, HeartPulse, History as HistoryIcon, House, Mail,
  ScrollText, ShieldCheck, Users, X, type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, useContext, type CSSProperties } from 'react'
import { Link, NavLink, Outlet, useMatch, useNavigate } from 'react-router'
import { AccountMenu } from './AccountMenu'
import type { Role } from './api/client'
import { useAuth } from './auth/context'
import { BrandMark, Tip } from './components'
import { usePreferences, type Messages } from './preferences/context'
import { SavedPatients } from './SavedPatients'
import { SavedContext } from './savedContext'
import './Rounds.css'
import { RailResizer } from './RailResizer'

type MessageKey = { [K in keyof Messages]: Messages[K] extends string ? K : never }[keyof Messages]

interface RailLink {
  to: string
  label: MessageKey
  icon: LucideIcon
  /** Current only on this exact path, for a link whose path starts its siblings'. */
  end?: boolean
}

/** Where each role can go from the rail, as keys into the messages. A new top-level
 * screen adds one entry here (and its route in routes.tsx). */
const RAIL_LINKS: Record<Role, readonly RailLink[]> = {
  nurse: [],
  clinician: [],
  admin: [
    { to: '/admin', label: 'navUsers', icon: Users, end: true },
    { to: '/admin/access', label: 'navAccess', icon: ShieldCheck },
    { to: '/admin/audit', label: 'navAudit', icon: ScrollText },
  ],
  // The patient portal (decision raggarwal24/015); its pages are in pages/portal/.
  patient: [
    { to: '/portal', label: 'navHome', icon: House, end: true },
    { to: '/portal/health', label: 'navMyHealth', icon: HeartPulse },
    { to: '/portal/documents', label: 'navDocuments', icon: Files },
    { to: '/portal/history', label: 'navHistory', icon: HistoryIcon },
    { to: '/portal/messages', label: 'navMessages', icon: Mail },
  ],
}

export default function Layout() {
  const { session, logOut, dismissSignIn } = useAuth()
  const { rail, setRail, railWidth, text } = usePreferences()
  const [resizing, setResizing] = useState(false)
  const navId = useId()
  const navigate = useNavigate()
  const onSignIn = useMatch('/sign-in') !== null
  const user = session.status === 'signed-in' && !onSignIn ? session.user : null
  const staff = user?.role === 'clinician' || user?.role === 'nurse'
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
    staff && 'app-shell--rounds',
    user?.role === 'admin' && 'app-shell--admin',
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
    <SavedPatients owner={user?.id}>
      <div className={shellClass} style={{ '--rail-width-expanded': `${railWidth}px` } as CSSProperties}>
        <a className="skip-link" href="#main">
          {text.skipLink}
        </a>
        <span className="visually-hidden" aria-live="polite" aria-atomic="true">
          {showSignIn && user && `${text.signedInAs} ${user.full_name}`}
        </span>
        {user && (
          <header className="app-rail">
            <div className="app-rail__top">
              {/* Icon only in both widths: the hidden words are its one name, the tip shows
                  them on hover and focus. */}
              <button
                type="button"
                className="app-rail__toggle has-tip"
                aria-expanded={rail === 'expanded'}
                aria-controls={navId}
                onClick={() => setRail(rail === 'expanded' ? 'collapsed' : 'expanded')}
              >
                <PanelLeft aria-hidden="true" size={18} />
                <span className="visually-hidden">{text.railToggle}</span>
                <Tip placement={rail === 'expanded' ? 'start' : 'side'}>{text.railToggle}</Tip>
              </button>
              <Brand className="app-rail__brand" />
            </div>
            <div className="app-rail__area">
              {staff ? text.clinicalWorkspace : user.role === 'patient' ? text.patientPortal : text.administration}
            </div>
            <nav id={navId} aria-label={text.mainNav} className="app-rail__nav">
              {staff ? <StaffNav /> : RAIL_LINKS[user.role].map((link) => {
                const Icon = link.icon
                return (
                  <NavLink key={link.to} to={link.to} end={link.end} aria-label={text[link.label]} className="app-rail__item has-tip">
                    <Icon aria-hidden="true" size={20} />
                    <span className="app-rail__label">{text[link.label]}</span>
                    <Tip placement="side">{text[link.label]}</Tip>
                  </NavLink>
                )
              })}
            </nav>
            {staff && <span className="rounds-synthetic"><FlaskConical size={15} aria-hidden="true" />{text.rounds.synthetic}</span>}
            <AccountMenu user={user} onLogOut={logOutAndLeave} />
            {!staff && <RailResizer onDragging={setResizing} />}
          </header>
        )}
        {!user && !onSignIn && <header className="app-header"><Brand className="app-header__brand" /></header>}
        {showSignIn && (
          <div className="sign-in-toast">
            <Check aria-hidden="true" size={20} strokeWidth={3} />
            <span>{text.signedIn}</span>
            <button ref={dismissButton} type="button" aria-label={text.dismissNotification} onClick={closeToast}>
              <X aria-hidden="true" size={16} />
            </button>
          </div>
        )}
        <main ref={main} id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </SavedPatients>
  )
}

function StaffNav() {
  const { text } = usePreferences()
  const { ids, origin: view } = useContext(SavedContext)
  const inPatients = useMatch('/patients/*')
  return (
    <>
      {([
        ['', text.rounds.worklist, Inbox],
        ['all', text.navPatients, Users],
        ['saved', text.rounds.saved, Bookmark],
      ] as const).map(([key, label, Icon]) => (
        <Link className="app-rail__item has-tip" aria-label={label} key={key} to={key ? '/patients?view=' + key : '/patients'}
          aria-current={inPatients && view === key ? 'page' : undefined}>
          <Icon size={20} aria-hidden="true" /><span className="app-rail__label">{label}</span>
          <Tip placement="side">{label}</Tip>
          {key === 'saved' && ids.length > 0 && <small aria-hidden="true">{ids.length}</small>}
        </Link>
      ))}
    </>
  )
}

/** The CareLoop brand: the cross, then "Care" and "Loop" (decision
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
