import { Check, ChevronRight, ChevronsUpDown, Languages, LogOut, UserRound, X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { User } from './api/client'
import { Tip, Select } from './components'
import { initials } from './format'
import { usePreferences } from './preferences/context'
import { LANGUAGES, type Language } from './preferences/messages'

export function AccountMenu({ user, onLogOut }: { user: User; onLogOut: () => void }) {
  const { theme, setTheme, language, setLanguage, text } = usePreferences()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDialogElement>(null)
  const role = text.roles[user.role]

  useLayoutEffect(() => {
    if (!open) return
    const dialog = panel.current!
    if (dialog.showModal) dialog.showModal()
    else dialog.setAttribute('open', '') // jsdom
    dialog.querySelector('button')?.focus()
  }, [open])

  function close() {
    const dialog = panel.current!
    if (dialog.close) dialog.close()
    else dialog.removeAttribute('open')
    setOpen(false)
    button.current?.focus()
  }

  return (
    <div className="account">
      <button
        ref={button}
        type="button"
        className="account__button has-tip"
        aria-label={`${user.full_name}, ${role}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(true)}
      >
        <span className="account__avatar" aria-hidden="true">{initials(user.full_name)}</span>
        <span className="account__identity">
          <strong>{user.full_name}</strong>
          <small>{role}</small>
        </span>
        <ChevronsUpDown aria-hidden="true" size={18} />
        <Tip placement="side">{text.accountMenu}</Tip>
      </button>
      {open && <dialog
        id={panelId}
        ref={panel}
        className="account__panel"
        aria-label={text.accountMenu}
        onCancel={close}
        onClick={event => { if (event.target === event.currentTarget) close() }}
      >
        <div className="pr-panel">
          <div className="pr-who">
            <span className="pr-initials" aria-hidden="true">{initials(user.full_name)}</span>
            <div><strong>{user.full_name}</strong><span>{role}</span></div>
            <button type="button" className="pr-close" onClick={close} aria-label={text.rounds.close}>
              <X aria-hidden="true" />
            </button>
          </div>
          <div className="pr-email">{user.email}</div>
          <Link className="pr-action" to="/account" onClick={close}>
            <UserRound aria-hidden="true" />{text.navAccount}<ChevronRight aria-hidden="true" />
          </Link>
          <div className="pr-controls">
            <div className="pr-section">
              <label className="pr-select">
                <Languages aria-hidden="true" />{text.language}
                <Select value={language} onChange={event => setLanguage(event.target.value as Language)}>
                  {LANGUAGES.map(({ id, name }) => <option key={id} lang={id} value={id}>{name}</option>)}
                </Select>
              </label>
            </div>
            <div className="pr-section">
              <div className="pr-label">{text.appearance}</div>
              <div className="pr-options pr-tiles" role="radiogroup" aria-label={text.appearance}>
                {(['light', 'dark'] as const).map(id => (
                  <label key={id} className="pr-choice">
                    <input type="radio" name={panelId} checked={theme === id} onChange={() => setTheme(id)} />
                    <span>
                      <Miniature night={id === 'dark'} />
                      <span>
                        {text.themes[id]}
                        {theme === id && <span className="pr-tick"><Check aria-hidden="true" /></span>}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <button type="button" className="pr-action pr-exit" onClick={() => { close(); onLogOut() }}>
            <LogOut aria-hidden="true" />{text.logOut}
          </button>
        </div>
      </dialog>}
    </div>
  )
}

function Miniature({ night }: { night: boolean }) {
  return <svg aria-hidden="true" className={'pr-mini'+(night?' pr-night':'')} viewBox="0 0 118 58" fill="none">
    <rect width="118" height="58" fill="var(--mini-bg)"/>
    <path fill="var(--mini-card)" d="M0 0h33v58H0z"/>
    <circle cx="7" cy="8" r="2.5" fill="var(--mini-accent)"/>
    <path d="M14 8h11M44 10h29" stroke="var(--mini-text)" strokeLinecap="round" strokeWidth="3"/>
    <rect x="4" y="17" width="25" height="6" rx="2" fill="var(--mini-accent)"/>
    <path d="M7 30h16M7 38h12" stroke="var(--mini-detail)" strokeWidth="2.5" strokeLinecap="round"/>
    <rect x="42" y="18" width="66" height="34" rx="4" fill="var(--mini-card)"/>
    {[27,35,43].map(y=><g key={y}>
      <circle cx="49" cy={y} r="2" fill="var(--mini-accent)"/>
      <path d={'M56 '+y+'h26m10 0h8'} stroke="var(--mini-detail)" strokeLinecap="round" strokeWidth="2.5"/>
    </g>)}
  </svg>
}
