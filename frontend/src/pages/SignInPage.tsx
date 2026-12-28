import { useId, useRef, useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { ArrowRight, CircleAlert, Eye, EyeOff, LockKeyhole, Mail } from 'lucide-react'
import { ApiError, type Role } from '../api/client'
import { homeFor, useAuth } from '../auth/context'
import { BrandMark, Button, Card, Field, PageHeading } from '../components'

const REFUSED_MESSAGE = "That email and password don't match. Try again."

export default function SignInPage() {
  const { session, logIn } = useAuth()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [error, setError] = useState<{ message: string; refused: boolean } | null>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const messageId = useId()
  const [sending, setSending] = useState(false)

  if (session.status === 'signed-in') {
    return <Navigate to={destinationFor(session.user.role, location.state)} replace />
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending) return
    setError(null)
    setPasswordVisible(false)
    setSending(true)
    try {
      await logIn(email, password)
    } catch (caught: unknown) {
      const refused = caught instanceof ApiError && caught.status === 401
      const message = caught instanceof ApiError ? caught.message : 'Something went wrong. Try again.'
      setError({ refused, message: refused ? REFUSED_MESSAGE : message })
      setPassword('')
      setSending(false)
      passwordRef.current?.focus()
    }
  }

  // Typing in either field takes the error away: the user is trying again.
  function edit(set: (value: string) => void, value: string) {
    set(value)
    setError(null)
  }

  const controlClass = error?.refused ? 'sign-in__control sign-in__control--error' : 'sign-in__control'
  const feedback = {
    'aria-invalid': error?.refused || undefined,
    'aria-describedby': error ? messageId : undefined,
    readOnly: sending,
  }

  return (
    <div className="sign-in">
      <div className="sign-in__panel">
        <Card>
          <BrandMark className="sign-in__mark" />
          <PageHeading title="Sign in to CareLoop" documentTitle="Sign in" />
          <form onSubmit={submit}>
            {/* Always present, so the words are announced when they appear. */}
            <p role="status" className="visually-hidden">
              {sending ? 'Signing in…' : ''}
            </p>
            <Field label="Email">
              {(control) => (
                <div className={controlClass}>
                  <Mail className="sign-in__icon" aria-hidden="true" focusable="false" size={22} />
                  <input
                    {...control}
                    {...feedback}
                    type="email"
                    autoComplete="username"
                    placeholder="name@example.com"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(event) => edit(setEmail, event.target.value)}
                  />
                </div>
              )}
            </Field>
            <Field label="Password">
              {(control) => (
                <div className={controlClass}>
                  <LockKeyhole className="sign-in__icon" aria-hidden="true" focusable="false" size={22} />
                  <input
                    {...control}
                    {...feedback}
                    ref={passwordRef}
                    type={passwordVisible ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => edit(setPassword, event.target.value)}
                  />
                  <button
                    type="button"
                    className="sign-in__password-toggle"
                    aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                    disabled={sending}
                    aria-controls={control.id}
                    onClick={() => setPasswordVisible((visible) => !visible)}
                  >
                    {passwordVisible ? (
                      <EyeOff aria-hidden="true" focusable="false" size={22} />
                    ) : (
                      <Eye aria-hidden="true" focusable="false" size={22} />
                    )}
                  </button>
                </div>
              )}
            </Field>
            {error && (
              <p className="sign-in__message" role="alert" id={messageId}>
                <CircleAlert className="sign-in__message-icon" aria-hidden="true" focusable="false" size={18} />
                <span>{error.message}</span>
              </p>
            )}
            <Button type="submit" variant="primary" className="sign-in__submit" disabled={sending}>
              {sending ? 'Signing in…' : 'Sign in'}
              {!sending && <ArrowRight aria-hidden="true" focusable="false" size={20} />}
            </Button>
          </form>
          <p className="sign-in__footer">Synthetic data only. Accounts are created by your administrator.</p>
        </Card>
      </div>
    </div>
  )
}

/** Back to the page the visitor asked for, or the role's first screen. The start page
 * only redirects by role, so going "back" to it is skipped. */
function destinationFor(role: Role, state: unknown): string {
  const from = (state as { from?: string } | null)?.from
  return from && from !== '/' ? from : homeFor(role)
}
