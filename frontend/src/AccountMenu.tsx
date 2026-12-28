import { Link } from 'react-router'
import { Check, ChevronDown, LogOut, Mail, Moon, Sun, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { User } from './api/client'
import { initials } from './format'
import { usePreferences, type Theme } from './preferences/context'
import { LANGUAGES, type Language } from './preferences/messages'

const THEMES: readonly { id: Theme; icon: LucideIcon }[] = [
  { id: 'light', icon: Sun },
  { id: 'dark', icon: Moon },
]

/** The top bar's one control (decision ymarwaha/035): a button with a person icon, the
 * user's name and a chevron, which opens a panel with who is signed in, the Language and
 * Appearance choices, and Log out. It replaces the separate language, dark mode and log
 * out controls, so the bar stays quiet and every setting is in one known place.
 *
 * The button is a disclosure: its name is the user's full name and role (under 768 px
 * index.css hides the name, leaving the icon, and the name still says it all),
 * `aria-expanded` gives the state and `aria-controls` points at the panel. Opening moves
 * focus to the chosen language. Each choice set is a radio group with one tab stop, where
 * the arrow keys move and choose, as native radios do; a choice applies at once. Escape
 * closes the panel and returns focus to the button, as does a click elsewhere or tabbing
 * out while focus was inside it.
 *
 * `onLogOut` signs out and leaves; the shell owns that (Layout.tsx). */
export function AccountMenu({ user, onLogOut }: { user: User; onLogOut: () => void }) {
  const { theme, setTheme, language, setLanguage, text } = usePreferences()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const wrapper = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const role = text.roles[user.role]

  function close() {
    const hadFocus = wrapper.current?.contains(document.activeElement) ?? false
    setOpen(false)
    if (hadFocus) button.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus()
    function closeOnOutside(event: PointerEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false)
    }
    function closeOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', closeOnOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  return (
    <div
      className="account"
      ref={wrapper}
      onBlur={(event) => {
        // Tabbing out of the panel closes it; a click elsewhere is handled above.
        if (open && event.relatedTarget && !wrapper.current?.contains(event.relatedTarget as Node)) {
          setOpen(false)
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="account__button"
        // Pins the name: the role is not on screen, and engines join spans differently.
        aria-label={`${user.full_name}, ${role}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="account__button-avatar" aria-hidden="true">
          {initials(user.full_name)}
        </span>
        {/* Names are never translated. The role is its own text node while the panel is
            shut, so tests find both on every screen. */}
        <span className="account__button-name app-header__name">{user.full_name}</span>
        <span className="visually-hidden">{role}</span>
        <ChevronDown className="account__chevron" aria-hidden="true" size={16} />
      </button>
      {open && (
        <div id={panelId} ref={panel} className="account__panel">
          {/* Who is signed in, as a profile band: initials, name with the role as a
              pill, and the email. "Signed in as" is for screen readers only. */}
          <div className="account__who">
            <span className="account__avatar" aria-hidden="true">
              {initials(user.full_name)}
            </span>
            <div className="account__identity">
              <p className="visually-hidden">{text.signedInAs}</p>
              <p className="account__name">{user.full_name}</p>
              <p className="account__role">{role}</p>
              <p className="account__email">
                <Mail aria-hidden="true" size={14} />
                <span>{user.email}</span>
              </p>
            </div>
          </div>
          <Choices label={text.language}>
            {LANGUAGES.map((l) => (
              <Choice
                key={l.id}
                className="account__language"
                checked={language === l.id}
                onChoose={() => setLanguage(l.id as Language)}
              >
                <span className="account__badge" aria-hidden="true">
                  {l.id.toUpperCase()}
                </span>
                <span className="account__language-words">
                  <span lang={l.id}>{l.name}</span>
                  {/* A hint in the interface's language, unless it would say the same. */}
                  {text.languageHints[l.id] !== l.name && (
                    <span className="account__hint">{text.languageHints[l.id]}</span>
                  )}
                </span>
                <Check className="account__check" aria-hidden="true" size={16} />
              </Choice>
            ))}
          </Choices>
          <Choices label={text.appearance} segmented>
            {THEMES.map(({ id, icon: Icon }) => (
              <Choice key={id} className="account__theme" checked={theme === id} onChoose={() => setTheme(id)}>
                <Icon aria-hidden="true" size={16} />
                {text.themes[id]}
              </Choice>
            ))}
          </Choices>
          <hr className="account__rule" />
          {(user.role === 'clinician' || user.role === 'nurse') &&
            <Link className="rounds-account" to="/account" onClick={close}>{text.navAccount}</Link>}
          <button type="button" className="account__logout" onClick={onLogOut}>
            <LogOut aria-hidden="true" size={16} />
            {text.logOut}
          </button>
        </div>
      )}
    </div>
  )
}

/** A labelled radio group of `Choice`s. The arrow keys move to the next or previous
 * choice, wrapping, and choose it. */
function Choices({ label, segmented = false, children }: { label: string; segmented?: boolean; children: ReactNode }) {
  const labelId = useId()

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
    if (step === undefined) return
    const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')]
    const at = radios.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    event.preventDefault()
    const next = radios[(at + step + radios.length) % radios.length]
    next.focus()
    next.click()
  }

  return (
    <div className="account__section">
      <p id={labelId} className="account__section-label">
        {label}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className={segmented ? 'account__segmented' : 'account__options'}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  )
}

/** One choice: a button that acts as a radio. Only the checked one takes a tab stop. */
function Choice({
  checked,
  onChoose,
  className,
  children,
}: {
  checked: boolean
  onChoose: () => void
  className: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      tabIndex={checked ? 0 : -1}
      className={className}
      onClick={onChoose}
    >
      {children}
    </button>
  )
}
