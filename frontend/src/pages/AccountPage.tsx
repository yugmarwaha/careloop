import { CircleCheck, Eye, EyeOff, KeyRound, LockKeyhole, Mail } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError, errorMessage } from '../api/client'
import { useAuth } from '../auth/context'
import { Button, Field, Notice, PageHeading, Tip } from '../components'
import { initials } from '../format'
import { useText } from '../preferences/context'
import { StillLabel } from './StillLabel'
import './AccountPage.css'

/** The shortest password the backend takes (`auth.PASSWORD_MIN_LENGTH`). */
const PASSWORD_MIN = 12

type PasswordField = 'current' | 'next' | 'again'
type Refusal = 'missing' | 'tooShort' | 'mismatch' | 'incorrect' | 'reused' | 'tooLong' | { detail: string }

export default function AccountPage() {
  const { session } = useAuth()
  const text = useText()
  const words = text.account
  const [shown, setShown] = useState<PasswordField | null>(null)
  const [error, setError] = useState<{ field: PasswordField; reason: Refusal } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)
  const [saving, setSaving] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  const inputs = useRef<Partial<Record<PasswordField, HTMLInputElement | null>>>({})

  // Saving disables the button, which drops its focus. Give it back for the retry.
  useEffect(() => { if (failure) submitButton.current?.focus({ preventScroll: true }) }, [failure])

  if (session.status !== 'signed-in') return null
  const { user } = session

  function refuse(field: PasswordField, reason: Refusal) {
    setError({ field, reason })
    inputs.current[field]?.focus()
  }

  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setFailure(null)
    setChanged(false)
    // Password managers can fill fields without dispatching a change event.
    const form = event.currentTarget
    const data = new FormData(form)
    const current = String(data.get('current') ?? '')
    const next = String(data.get('next') ?? '')
    if (!current) return refuse('current', 'missing')
    if ([...next].length < PASSWORD_MIN) return refuse('next', 'tooShort')
    if (data.get('again') !== next) return refuse('again', 'mismatch')
    setSaving(true)
    try {
      await api.changePassword(current, next)
      form.reset()
      setShown(null)
      setError(null)
      setChanged(true)
      // The confirmation is beside the button, so keep it in view.
      heading.current?.focus({ preventScroll: true })
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) {
        if (caught.message === 'Your current password is not right.') return refuse('current', 'incorrect')
        if (caught.message.startsWith('Your new password is the same')) return refuse('next', 'reused')
        if (caught.message.startsWith('Your new password can have at most')) return refuse('next', 'tooLong')
        return refuse(caught.message.startsWith('Your current password') ? 'current' : 'next', { detail: caught.message })
      }
      setFailure(errorMessage(caught))
    } finally {
      setSaving(false)
    }
  }

  function field(name: PasswordField) {
    const visible = shown === name
    const toggle = (visible ? words.hide : words.show)(words[name])
    const reason = error?.field === name ? error.reason : null
    let message: string | undefined
    if (reason === 'tooShort') message = words.tooShort(PASSWORD_MIN)
    else if (reason) message = typeof reason === 'string' ? words[reason] : reason.detail
    return (
      <Field
        label={words[name]}
        hint={name === 'next' && !message ? words.hint(PASSWORD_MIN) : undefined}
        error={message}
        required
      >
        {(control) => (
          <div className="account-page__input">
            <input
              {...control}
              name={name}
              ref={(element) => { inputs.current[name] = element }}
              type={visible ? 'text' : 'password'}
              autoComplete={name === 'current' ? 'current-password' : 'new-password'}
              autoCapitalize="none"
              spellCheck={false}
              readOnly={saving}
              onChange={() => {
                setChanged(false)
                setFailure(null)
                setError(null)
              }}
            />
            <Button
              className="has-tip"
              variant="quiet"
              disabled={saving}
              aria-label={toggle}
              aria-controls={control.id}
              onClick={() => setShown(visible ? null : name)}
            >
              {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              <Tip>{toggle}</Tip>
            </Button>
          </div>
        )}
      </Field>
    )
  }

  return (
    <div className="account-page">
      <PageHeading title={text.navAccount} />
      <div className="account-page__grid">
        <section className="card" aria-labelledby="account-who">
          <div className="account-page__person">
            <span className="account-page__avatar" aria-hidden="true">{initials(user.full_name)}</span>
            <div>
              <h2 id="account-who" dir="auto">{user.full_name}</h2>
              <p>{text.roles[user.role]}</p>
            </div>
          </div>
          <p className="account-page__email"><Mail size={18} aria-hidden="true" />{user.email}</p>
        </section>
        <section className="card" aria-labelledby="change-password">
          <h2 id="change-password" ref={heading} tabIndex={-1}>
            <KeyRound size={21} aria-hidden="true" />{words.change}
          </h2>
          <form method="post" onSubmit={change} noValidate>
            <input type="hidden" name="username" autoComplete="username" value={user.email} />
            {field('current')}
            {field('next')}
            {field('again')}
            <p className="account-page__note"><LockKeyhole size={15} aria-hidden="true" />{words.sessions}</p>
            <div className="account-page__submit">
              <Button ref={submitButton} type="submit" variant="primary" disabled={saving}>
                <StillLabel labels={[words.change, words.changing]}>
                  {saving ? words.changing : words.change}
                </StillLabel>
              </Button>
              <div>
                <div className="account-page__status" role="status">
                  {changed && <><CircleCheck size={18} aria-hidden="true" />{words.changed}</>}
                </div>
                {failure && <Notice tone="error">{failure}</Notice>}
              </div>
            </div>
          </form>
        </section>
      </div>
    </div>
  )
}
