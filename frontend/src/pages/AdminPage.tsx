import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Search, UserMinus, UserPlus, Users, X } from 'lucide-react'
import { api, errorMessage, type AdminUser, type NewUser, type Role } from '../api/client'
import { useAuth } from '../auth/context'
import { useText } from '../preferences/context'
import { Button, ConfirmDialog, Field, Notice, Select, StateMessage, StatusLabel } from '../components'
import { formatDate, initials } from '../format'
import { AdminToast } from './AdminToast'
import { StillLabel } from './StillLabel'
import './AdminPage.css'

function useLabels() {
  const text = useText()
  const labels = text.adminUsers
  return {
    labels, text, retry: text.tryAgain,
    roles: { ...text.roles, admin: labels.administrator, clinician: labels.clinician },
  }
}

function useList<T>(load: () => Promise<T[]>) {
  const [rows, setRows] = useState<T[] | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    load().then(
      (list) => { if (live) setRows(list) },
      (caught: unknown) => { if (live) setError(errorMessage(caught)) },
    )
    return () => { live = false }
  }, [attempt, load])
  return { rows, setRows, error, retry: () => { setError(''); setAttempt(attempt + 1) } }
}

function Identity({ user }: { user: AdminUser }) {
  return (
    <span className="users-person">
      <span className="users-initials" aria-hidden="true">{initials(user.full_name)}</span>
      <span><strong dir="auto">{user.full_name}</strong><small>{user.email}</small></span>
    </span>
  )
}

function normalize(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

export default function AdminPage() {
  const { session } = useAuth()
  const { labels, text, roles, retry } = useLabels()
  const { rows: users, setRows: setUsers, error, retry: reload } = useList(api.users)
  const [search, setSearch] = useState('')
  const [selected, select] = useState<number>()
  const [adding, setAdding] = useState(false)
  const [confirming, setConfirming] = useState<AdminUser | null>(null)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState('')
  const [notice, setNotice] = useState('')
  const add = useRef<HTMLButtonElement>(null)
  const finder = useRef<HTMLInputElement>(null)
  const detail = useRef<HTMLElement>(null)
  const deactivateButton = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const activeRow = useRef<HTMLButtonElement>(null)
  const query = normalize(search)
  const rows = (users ?? []).filter((u) => !query ||
    normalize([u.full_name, u.email, roles[u.role], u.patient_name].join(' ')).includes(query))
  const current = rows.find((u) => u.id === selected) ?? rows[0]
  const busy = adding || pending

  useEffect(() => {
    if (busy || !restoreFocus.current) return
    restoreFocus.current = false
    if (failure) deactivateButton.current?.focus()
    else {
      add.current?.focus()
      activeRow.current?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [busy, failure, notice])

  function finish() {
    restoreFocus.current = true
    setAdding(false)
  }

  function choose(user: AdminUser) {
    select(user.id)
    setFailure('')
    setNotice('')
    // Match the container breakpoint even when the rail changes width.
    const panel = detail.current
    if (panel?.parentElement && panel.parentElement.clientWidth <= 730) panel.focus()
  }

  function created(user: AdminUser) {
    setUsers([...(users ?? []), user].sort((a, b) => a.full_name.localeCompare(b.full_name) || a.id - b.id))
    select(user.id)
    setSearch('')
    setNotice(labels.created(user.full_name))
    finish()
  }

  async function deactivate(user: AdminUser) {
    setConfirming(null)
    setPending(true)
    setFailure('')
    setNotice('')
    try {
      const updated = await api.deactivateUser(user.id)
      setUsers((list) => list?.map((u) => u.id === updated.id ? updated : u) ?? null)
      setNotice(labels.signedOut(updated.full_name))
      finish()
    } catch (caught: unknown) {
      setFailure(errorMessage(caught))
      restoreFocus.current = true
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="admin-users">
      <div className="users-head">
        <h1>{text.navUsers} {users && <span>{users.length.toLocaleString()}</span>}</h1>
        <Button className="users-main" ref={add} icon={UserPlus} disabled={!users || busy}
          onClick={() => { setNotice(''); setFailure(''); setAdding(true) }}>
          {labels.add}
        </Button>
      </div>
      <AdminToast message={notice} onDismiss={() => setNotice('')} />
      {error ? (
        <Notice tone="error">{error} <Button onClick={reload}>{retry}</Button></Notice>
      ) : !users ? (
        <StateMessage variant="loading" label={labels.loading} />
      ) : (
        <div className="users-columns">
          <section className="users-panel users-list" aria-label={text.navUsers}>
            <div className="users-find">
              <Search aria-hidden="true" />
              <Field label={labels.search} labelHidden>
                {(control) => (
                  <input {...control} type="search" ref={finder} value={search} disabled={pending}
                    placeholder={labels.placeholder}
                    onChange={(e) => { setSearch(e.target.value); setFailure(''); setNotice('') }} />
                )}
              </Field>
            </div>
            {!rows.length ? (
              <div className="users-empty">
                <Users aria-hidden="true" />
                {users.length ? labels.noMatches : labels.empty}
                {!!users.length && <Button onClick={() => { setSearch(''); finder.current?.focus() }}>
                  {labels.clear}
                </Button>}
              </div>
            ) : rows.map((user) => (
              <button key={user.id} disabled={busy} ref={current.id === user.id ? activeRow : null}
                aria-pressed={!adding && current.id === user.id}
                onClick={() => choose(user)}>
                <Identity user={user} />
              </button>
            ))}
          </section>
          <section ref={detail} tabIndex={-1} className="users-panel users-detail" aria-label={labels.details}>
            {adding ? <AddUserForm onAdded={created} onCancel={finish} /> : !current ? (
              <p>{labels.select}</p>
            ) : (
              <>
                <Identity user={current} />
                <dl aria-live="polite">
                  <div>
                    <dt>{labels.role}</dt>
                    <dd>{roles[current.role]}
                      {current.patient_name && <small>{labels.linkedTo(current.patient_name)}</small>}
                    </dd>
                  </div>
                  <div>
                    <dt>{labels.status}</dt>
                    <dd>
                      <StatusLabel tone={current.is_active ? 'human' : 'neutral'}>
                        {current.is_active ? labels.active : labels.inactive}
                      </StatusLabel>
                    </dd>
                  </div>
                </dl>
                {session.status === 'signed-in' && current.id === session.user.id ? (
                  <small>{labels.ownAccount}</small>
                ) : current.is_active && (
                  <Button ref={deactivateButton} className="users-deactivate" icon={UserMinus}
                    aria-label={labels.deactivateUser(current.full_name)}
                    disabled={pending} onClick={() => setConfirming(current)}>
                    {pending ? labels.deactivating : labels.deactivate}
                  </Button>
                )}
                {failure && <Notice tone="error">{failure}</Notice>}
              </>
            )}
          </section>
        </div>
      )}
      {confirming && (
        <ConfirmDialog title={labels.question(confirming.full_name)}
          confirmLabel={labels.deactivate} cancelLabel={text.cancel}
          onConfirm={() => void deactivate(confirming)} onCancel={() => setConfirming(null)}>
          <p className="users-confirm">{confirming.email}</p>
          {labels.consequence}
        </ConfirmDialog>
      )}
    </div>
  )
}

// Only mount the picker for a portal account. Changing roles discards its selection.
function PatientPicker({ error, disabled }: { error?: string; disabled: boolean }) {
  const { labels, retry } = useLabels()
  const patients = useList(api.patients)
  if (patients.error) return (
    <div className="users-picker-error">
      <Notice tone="error">{patients.error} <Button onClick={patients.retry}>{retry}</Button></Notice>
    </div>
  )
  return (
    <Field label={labels.patient} required error={error}
      hint={error ? undefined : labels.patientHint}>
      {(control) => (
        <Select {...control} name="patient_id" defaultValue="" disabled={disabled}>
          <option value="">{!patients.rows ? labels.loadingPatients
            : patients.rows.length ? labels.choosePatient : labels.noPatients}</option>
          {patients.rows?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.full_name} · {p.mrn}{p.date_of_birth && ' · ' + labels.born + formatDate(p.date_of_birth)}
            </option>
          ))}
        </Select>
      )}
    </Field>
  )
}

function AddUserForm({ onAdded, onCancel }: { onAdded: (user: AdminUser) => void; onCancel: () => void }) {
  const { labels, text, roles } = useLabels()
  const [role, setRole] = useState<Role>('nurse')
  const [error, setError] = useState<Partial<Record<keyof NewUser, string>>>({})
  const [failure, setFailure] = useState('')
  const [sending, setSending] = useState(false)
  const nameInput = useRef<HTMLInputElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  useEffect(() => nameInput.current?.focus(), [])
  useEffect(() => { if (failure) submitButton.current?.focus() }, [failure])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending) return
    const form = event.currentTarget
    const values = new FormData(form)
    const email = String(values.get('email')).trim().toLowerCase()
    const name = String(values.get('full_name')).trim()
    const password = String(values.get('password'))
    const patientId = Number(values.get('patient_id'))
    function invalid(field: keyof NewUser, message: string) {
      setError({ [field]: message })
      form.querySelector<HTMLElement>(`[name="${field}"]`)?.focus()
    }
    if (!name) return invalid('full_name', labels.missingName)
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return invalid('email', labels.invalidEmail)
    }
    if (role === 'patient' && !patientId) return invalid('patient_id', labels.missingPatient)
    if (Array.from(password).length < 12) return invalid('password', labels.shortPassword)
    setFailure('')
    setError({})
    setSending(true)
    try {
      onAdded(await api.addUser({ email, full_name: name, role, password, ...(role === 'patient' && { patient_id: patientId }) }))
    } catch (caught: unknown) {
      setFailure(errorMessage(caught))
      setSending(false)
    }
  }

  return (
    <form noValidate aria-labelledby="users-title" autoComplete="off" onSubmit={submit}
      onChange={() => { setError({}); setFailure('') }}>
      <div className="users-head">
        <h2 id="users-title">{labels.add}</h2>
        <Button variant="quiet" aria-label={labels.close} disabled={sending} onClick={onCancel}><X aria-hidden="true" /></Button>
      </div>
      <Field label={labels.fullName} required error={error.full_name}>
        {(control) => <input {...control} ref={nameInput} name="full_name" maxLength={200} disabled={sending} />}
      </Field>
      <Field label={labels.email} required error={error.email}>
        {(control) => <input {...control} name="email" type="email" maxLength={254} disabled={sending} />}
      </Field>
      <Field label={labels.role} required>
        {(control) => (
          <Select {...control} value={role} disabled={sending} onChange={(e) => setRole(e.target.value as Role)}>
            {Object.entries(roles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Select>
        )}
      </Field>
      {role === 'patient' && <PatientPicker disabled={sending} error={error.patient_id} />}
      <Field label={labels.password} required error={error.password}
        hint={error.password ? undefined : labels.passwordHint}>
        {(control) => <input {...control} name="password" type="password" autoComplete="new-password"
          minLength={12} maxLength={1024} disabled={sending} />}
      </Field>
      <div className="users-actions">
        <Button onClick={onCancel} disabled={sending}>{text.cancel}</Button>
        <Button ref={submitButton} type="submit" className="users-main" disabled={sending}>
          <StillLabel labels={[labels.create, labels.creating]}>
            {sending ? labels.creating : labels.create}
          </StillLabel>
        </Button>
      </div>
      {failure && <Notice tone="error">{failure}</Notice>}
    </form>
  )
}
