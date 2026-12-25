import { useRef, useState, type FormEvent } from 'react'
import { api, ApiError, errorMessage } from '../api/client'
import { useAuth } from '../auth/context'
import { CircleCheck } from 'lucide-react'
import { Button, Field, Notice, PageHeading, StatusLabel } from '../components'
import { initials } from '../format'
import { useText } from '../preferences/context'
import './AccountPage.css'

/** The shortest password the backend takes (`auth.PASSWORD_MIN_LENGTH`). */
export const PASSWORD_MIN = 12

type PasswordField = 'current' | 'next' | 'again'

/** The Account page, at `/account`, for every role: a narrow centred column with who is
 * signed in (initials, name, email, role) and **Change password** (`POST /auth/password`). The two new passwords must match, and be at
 * least 12 characters, before anything is sent. The server's refusal shows on the
 * field it is about: a wrong current password on Current password, the rest on New
 * password. Success clears the form, announces "Your password is changed." and puts
 * focus on the form's heading; the user's other browsers are signed out. */
export default function AccountPage() {
  const { session } = useAuth()
  const text = useText()
  const [values, setValues] = useState<Record<PasswordField, string>>({ current: '', next: '', again: '' })
  const [errors, setErrors] = useState<Partial<Record<PasswordField, string>>>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const inputs = useRef<Partial<Record<PasswordField, HTMLInputElement | null>>>({})

  if (session.status !== 'signed-in') return null // RequireRole renders this page signed in
  const { user } = session

  function set(field: PasswordField, value: string) {
    setValues((v) => ({ ...v, [field]: value }))
    setErrors((e) => ({ ...e, [field]: undefined }))
    setStatus('')
  }

  function refuse(field: PasswordField, message: string) {
    setErrors({ [field]: message })
    inputs.current[field]?.focus()
  }

  async function change(event: FormEvent) {
    event.preventDefault()
    setFailure(null)
    if (!values.current) return refuse('current', 'Write your current password.')
    if (values.next.length < PASSWORD_MIN) {
      return refuse('next', `Your new password needs at least ${PASSWORD_MIN} characters.`)
    }
    if (values.again !== values.next) return refuse('again', 'The two new passwords do not match.')
    setSaving(true)
    try {
      await api.changePassword(values.current, values.next)
      setValues({ current: '', next: '', again: '' })
      setErrors({})
      setStatus('Your password is changed.')
      heading.current?.focus()
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) {
        refuse(caught.message.startsWith('Your current password') ? 'current' : 'next', caught.message)
      } else {
        setFailure(errorMessage(caught))
      }
    } finally {
      setSaving(false)
    }
  }

  const field = (name: PasswordField, label: string, autoComplete: string, hint?: string) => (
    <Field label={label} hint={hint} error={errors[name]} required>
      {(control) => (
        <input
          {...control}
          ref={(element) => {
            inputs.current[name] = element
          }}
          type="password"
          autoComplete={autoComplete}
          value={values[name]}
          onChange={(event) => set(name, event.target.value)}
        />
      )}
    </Field>
  )

  return (
    <div className="account-page">
      <PageHeading title="Account" />
      <section className="card account-page__who" aria-labelledby="account-who">
        <h2 id="account-who" className="visually-hidden">Who is signed in</h2>
        <span className="account-page__avatar" aria-hidden="true">{initials(user.full_name)}</span>
        <dl className="account-page__details">
          <dt className="visually-hidden">Name</dt>
          <dd className="account-page__name">{user.full_name}</dd>
          <dt className="visually-hidden">Email</dt>
          <dd className="account-page__email">{user.email}</dd>
          <dt className="visually-hidden">Role</dt>
          <dd className="account-page__role">
            <StatusLabel icon={null}>{text.roles[user.role]}</StatusLabel>
          </dd>
        </dl>
      </section>
      <section className="card card--flush account-page__password" aria-labelledby="change-password">
        <div className="card__header">
          <h2 id="change-password" ref={heading} tabIndex={-1}>
            Change password
          </h2>
        </div>
        <div className="account-page__body">
          {/* On the page from the start, so its change is announced (decision raggarwal24/010). */}
          <p className="account-page__status" role="status">
            {status && <CircleCheck aria-hidden="true" focusable="false" size={16} />}
            {status}
          </p>
          <form className="account-page__form" onSubmit={change} noValidate>
            {field('current', 'Current password', 'current-password')}
            {field('next', 'New password', 'new-password', `At least ${PASSWORD_MIN} characters.`)}
            {field('again', 'New password again', 'new-password')}
            {failure && <Notice tone="error">{failure}</Notice>}
            <div className="account-page__actions">
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? 'Changing…' : 'Change password'}
              </Button>
              <p className="small muted">Signs you out in every other browser.</p>
            </div>
          </form>
        </div>
      </section>
    </div>
  )
}
