import { useEffect, useId, useRef, useState, type AnimationEvent, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { CircleAlert, FileSearch, GitCompareArrows, LockKeyhole, Mail, ShieldCheck } from 'lucide-react'
import { ApiError, type Role } from '../api/client'
import { homeFor, useAuth } from '../auth/context'
import { BrandMark, Button, Card, Field, PageHeading } from '../components'
import { SignInArt } from './SignInArt'

/** How long the green ticks show after the server accepts the details, before the page
 * moves on (decision ymarwaha/029). The ticks draw in over about a second (the
 * password's 200 ms after the email's, see `.sign-in__tick` in index.css), so this
 * leaves a short beat with both finished. Under reduced motion they just appear, and
 * the pause is shorter. */
export const SUCCESS_PAUSE_MS = 1300
export const SUCCESS_PAUSE_REDUCED_MS = 600

/** What a refusal of the email and password says. The server's own words ("Email or
 * password is incorrect.") are right but flat; other errors, such as the server not
 * answering, keep their own text. */
export const REFUSED_MESSAGE = "That email and password don't match. Try again."

/** Mock-up 1 (proposal section 5, "Sign in"), restyled by decision ymarwaha/029: a
 * rounded white card centred both ways on a soft navy-to-teal backdrop that runs under
 * the clear top bar, headed by the CareLoop mark, "Welcome back" and the line "Sign in
 * to CareLoop" (the browser tab still says "Sign in"), each field an icon over
 * an underline with its label kept for screen readers, and a dark pill **Sign in**
 * inside the card. Only email and password: no "remember me" and no reset link, because
 * accounts are made by the admin. The email is sent as typed; the backend matches it in
 * any letter case and refuses one over 254 characters, so the field stops there.
 *
 * A refusal or any other error gives the card a short shake, turns both underlines red
 * with an alert icon at each end, marks both inputs invalid, and shows one red line
 * under the password (`role="alert"`, and each input's `aria-describedby`). The
 * password is cleared and focused; typing in either field clears the error. Accepted
 * details draw a green tick at the end of each field, then the user goes back to the
 * page they asked for, or to their role's first screen. A user who arrives already
 * signed in goes there at once. */
export default function SignInPage() {
  const { session, logIn } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Counts errors, so a second refusal with the same words replays the message's entrance.
  const [errorCount, setErrorCount] = useState(0)
  const [shaking, setShaking] = useState(false)
  const passwordRef = useRef<HTMLInputElement>(null)
  const messageId = useId()
  // True from the click until a refusal. A session that turns signed-in while this is
  // true was made here, so it shows the ticks; one that was signed in already is not.
  const [sending, setSending] = useState(false)

  const user = session.status === 'signed-in' ? session.user : null
  const succeeded = sending && user !== null
  const destination = user ? destinationFor(user.role, location.state) : null

  useEffect(() => {
    if (!succeeded || !destination) return
    const pause = prefersReducedMotion() ? SUCCESS_PAUSE_REDUCED_MS : SUCCESS_PAUSE_MS
    const timer = window.setTimeout(() => navigate(destination, { replace: true }), pause)
    return () => window.clearTimeout(timer)
  }, [succeeded, destination, navigate])

  if (destination && !succeeded) return <Navigate to={destination} replace />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSending(true)
    try {
      await logIn(email, password)
      // Stay "sending": the effect above shows the ticks, then leaves.
    } catch (caught: unknown) {
      setError(messageFor(caught))
      setErrorCount((count) => count + 1)
      setShaking(true)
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

  // The shake is a class on the panel, removed when it ends so the next error replays
  // it. Only the panel's own animation counts: the ticks' and icons' bubble up too.
  function shakeEnded(event: AnimationEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) setShaking(false)
  }

  const controlClass = [
    'sign-in__control',
    succeeded && 'sign-in__control--done',
    error && 'sign-in__control--error',
  ]
    .filter(Boolean)
    .join(' ')
  const ending = succeeded ? <DrawnTick /> : error ? <ErrorMark /> : null
  const invalid = error
    ? ({ 'aria-invalid': true, 'aria-describedby': messageId } as const)
    : ({ 'aria-invalid': undefined } as const)

  return (
    <div className="sign-in">
      {/* The left half: the idea in one picture and one line. Decorative but for the
          words, which say what the tool is for. */}
      <div className="sign-in__art">
        <SignInArt className="sign-in__art-svg" />
        <div className="sign-in__pitch">
          <p className="sign-in__pitch-title">Every fact, traced to its source.</p>
          <p className="sign-in__pitch-text">
            Read clinical documents, verify what they say, and resolve conflicts with the evidence one click away.
          </p>
          <ul className="sign-in__points" aria-label="What CareLoop does">
            <li>
              <FileSearch aria-hidden="true" size={15} />
              Source-linked facts
            </li>
            <li>
              <GitCompareArrows aria-hidden="true" size={15} />
              Conflict detection
            </li>
            <li>
              <ShieldCheck aria-hidden="true" size={15} />
              Clinician sign-off
            </li>
          </ul>
        </div>
      </div>
      <div
        className={shaking ? 'sign-in__panel sign-in__panel--shake' : 'sign-in__panel'}
        onAnimationEnd={shakeEnded}
      >
        <Card>
          <BrandMark className="sign-in__mark" />
          <PageHeading title="Welcome back" subtitle="Sign in to CareLoop" documentTitle="Sign in" />
          <form onSubmit={submit}>
            {/* Always present, so the words are announced when they appear. */}
            <p role="status" className="visually-hidden">
              {succeeded ? 'Signed in' : ''}
            </p>
            <Field label="Email" required labelHidden>
              {(control) => (
                <div className={controlClass}>
                  <Mail className="sign-in__icon" aria-hidden="true" focusable="false" size={22} />
                  <input
                    {...control}
                    {...invalid}
                    type="email"
                    autoComplete="username"
                    placeholder="Email"
                    maxLength={254}
                    value={email}
                    onChange={(event) => edit(setEmail, event.target.value)}
                  />
                  {ending}
                </div>
              )}
            </Field>
            <Field label="Password" required labelHidden>
              {(control) => (
                <div className={controlClass}>
                  <LockKeyhole className="sign-in__icon" aria-hidden="true" focusable="false" size={22} />
                  <input
                    {...control}
                    {...invalid}
                    ref={passwordRef}
                    type="password"
                    autoComplete="current-password"
                    placeholder="Password"
                    value={password}
                    onChange={(event) => edit(setPassword, event.target.value)}
                  />
                  {ending}
                </div>
              )}
            </Field>
            {error && (
              <p className="sign-in__message" role="alert" id={messageId} key={errorCount}>
                <CircleAlert className="sign-in__message-icon" aria-hidden="true" focusable="false" size={18} />
                <span>{error}</span>
              </p>
            )}
            <Button type="submit" variant="primary" className="sign-in__submit" disabled={sending}>
              {succeeded ? 'Signed in' : sending ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
          <p className="sign-in__footer">Synthetic data only. Accounts are created by your administrator.</p>
        </Card>
      </div>
    </div>
  )
}

/** The words for a failed sign-in: our own for a refusal, the client's for the rest. */
function messageFor(caught: unknown): string {
  if (caught instanceof ApiError) return caught.status === 401 ? REFUSED_MESSAGE : caught.message
  return 'Something went wrong. Try again.'
}

/** Read when the ticks start, so a change of the setting mid-session is honoured. jsdom
 * has no matchMedia, so tests take the full pause. */
function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/** Lucide's `Check` drawn by hand, so its one path can carry `pathLength` and be drawn
 * in as a stroke (`.sign-in__tick` in index.css). Decorative: the status line says it. */
function DrawnTick() {
  return (
    <svg
      className="sign-in__tick"
      viewBox="0 0 24 24"
      width={22}
      height={22}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M20 6 9 17l-5-5" pathLength={1} />
    </svg>
  )
}

/** The red mark at the end of each field after an error. Decorative: the message says it. */
function ErrorMark() {
  return <CircleAlert className="sign-in__error-mark" aria-hidden="true" focusable="false" size={22} />
}

/** Back to the page the visitor asked for, or the role's first screen. The start page
 * only redirects by role, so going "back" to it is skipped. */
function destinationFor(role: Role, state: unknown): string {
  const from = (state as { from?: string } | null)?.from
  return from && from !== '/' ? from : homeFor(role)
}
