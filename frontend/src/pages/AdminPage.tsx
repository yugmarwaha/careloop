import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Ban, UserMinus, UserPlus, UserX } from 'lucide-react'
import {
  api,
  errorMessage,
  type AdminPatient,
  type AdminUser,
  type AuditEvent,
  type NewUser,
  type Role,
  type StaffAccess,
} from '../api/client'
import { useAuth } from '../auth/context'
import { useText } from '../preferences/context'
import {
  Button,
  ConfirmDialog,
  CountPill,
  Field,
  Notice,
  PageHeading,
  StateMessage,
  StatusLabel,
} from '../components'
import { formatDate, initials } from '../format'
import './AdminPage.css'

/** Mock-up 8 (proposal section 5, "Admin"), at `/admin`: an admin console. The users
 * table on 8 of 12 columns, patient access on the other 4, and recent audit events full
 * width under both. Everything here comes from the `/admin` endpoints and `GET /audit`,
 * which carry no clinical content. Each change the admin makes is audited by the backend,
 * so the audit table reloads after one. Deactivate and Remove both ask first in a
 * `ConfirmDialog`: neither can be undone from this screen without re-entering details. */
export default function AdminPage() {
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [auditVersion, setAuditVersion] = useState(0)
  const changed = useCallback(() => setAuditVersion((version) => version + 1), [])

  useEffect(() => {
    api.users().then(setUsers, (caught: unknown) => setError(errorMessage(caught)))
  }, [])

  const replaceUser = useCallback((changedUser: AdminUser) => {
    setUsers((list) => {
      const others = (list ?? []).filter((u) => u.id !== changedUser.id)
      return [...others, changedUser].sort(byName)
    })
  }, [])

  return (
    <div className="admin-page">
      <PageHeading title="Users and access" />
      {/* At the top: the patient-access card needs the same list. */}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="grid-12">
        <div className="col-8">
          <UsersCard users={users} onUserChanged={replaceUser} onAudited={changed} />
        </div>
        <div className="col-4">
          <PatientAccessCard users={users ?? []} onAudited={changed} />
        </div>
        {/* Full width: four columns of events would wrap every cell in a side panel. */}
        <AuditCard version={auditVersion} />
      </div>
    </div>
  )
}

/** A card whose header row holds its title, an optional count and one action, with the
 * content under a hairline. A named region, so screen-reader users can jump to it. */
function AdminCard({
  title,
  count,
  action,
  className,
  children,
}: {
  title: string
  count?: number
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  const headingId = useId()
  return (
    <section className={`card card--flush admin-card ${className ?? ''}`} aria-labelledby={headingId}>
      <div className="card__header">
        <div className="admin-card__title">
          <h2 id={headingId}>{title}</h2>
          {count !== undefined && <CountPill count={count} />}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

// --- users ---------------------------------------------------------------------------

function UsersCard({
  users,
  onUserChanged,
  onAudited,
}: {
  users: AdminUser[] | null
  onUserChanged: (user: AdminUser) => void
  onAudited: () => void
}) {
  const { session } = useAuth()
  const text = useText()
  const myId = session.status === 'signed-in' ? session.user.id : null
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The user whose Deactivate is waiting on the confirm dialog.
  const [confirming, setConfirming] = useState<AdminUser | null>(null)
  // A deactivated user loses their Deactivate button, which had focus: say what
  // happened, and put focus on Add user rather than the page.
  const [announcement, setAnnouncement] = useState('')
  const addUser = useRef<HTMLButtonElement>(null)
  // Closing the form brings Add user back; focus moves to it once it is rendered.
  const [focusAdd, setFocusAdd] = useState(false)
  useEffect(() => {
    if (!focusAdd) return
    addUser.current?.focus()
    setFocusAdd(false)
  }, [focusAdd])

  async function deactivate(user: AdminUser) {
    setError(null)
    try {
      onUserChanged(await api.deactivateUser(user.id))
      onAudited()
      setAnnouncement(`${user.full_name} is deactivated and signed out.`)
      addUser.current?.focus()
    } catch (caught: unknown) {
      setError(errorMessage(caught))
    }
  }

  return (
    <>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      <AdminCard
        title="Users"
        count={users?.length}
        className="admin-users"
        // Hidden while its form is open: one "Add user" button on screen at a time.
        action={!adding && (
          <Button ref={addUser} variant="primary" size="small" icon={UserPlus} onClick={() => setAdding(true)}>
            Add user
          </Button>
        )}
      >
        {adding && (
          <AddUserForm
            onAdded={(user) => {
              onUserChanged(user)
              onAudited()
              setAdding(false)
              setFocusAdd(true)
            }}
            onCancel={() => {
              setAdding(false)
              setFocusAdd(true)
            }}
          />
        )}
        {error && <div className="admin-card__notice"><Notice tone="error">{error}</Notice></div>}
        {users === null ? (
          <div className="admin-card__state">
            <StateMessage variant="loading" label="Loading users" />
          </div>
        ) : (
          <table className="data-table admin-table">
            <thead>
              <tr>
                <th scope="col">User</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className={user.is_active ? undefined : 'admin-users__inactive'}>
                  <td>
                    <span className="admin-person">
                      <span className="admin-person__avatar" aria-hidden="true">{initials(user.full_name)}</span>
                      <span className="admin-person__who">
                        <span className="admin-person__name">{user.full_name}</span>
                        <span className="admin-person__email">{user.email}</span>
                      </span>
                    </span>
                  </td>
                  <td>
                    {text.roles[user.role]}
                    {/* A portal account names its patient, so the admin sees whose record it reads. */}
                    {user.patient_name && <span className="muted"> of {user.patient_name}</span>}
                  </td>
                  <td>
                    {user.is_active ? (
                      <StatusLabel tone="human">Active</StatusLabel>
                    ) : (
                      <StatusLabel tone="neutral" icon={Ban}>Deactivated</StatusLabel>
                    )}
                  </td>
                  <td className="admin-table__action">
                    {user.is_active && user.id !== myId && (
                      <Button
                        variant="quiet"
                        size="small"
                        icon={UserX}
                        aria-label={`Deactivate ${user.full_name}`}
                        onClick={() => setConfirming(user)}
                      >
                        Deactivate
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </AdminCard>
      {confirming && (
        <ConfirmDialog
          title={`Deactivate ${confirming.full_name}?`}
          confirmLabel="Deactivate"
          onConfirm={() => {
            setConfirming(null)
            void deactivate(confirming)
          }}
          onCancel={() => setConfirming(null)}
        >
          They are signed out at once and can no longer sign in.
        </ConfirmDialog>
      )}
    </>
  )
}

const EMPTY_USER: NewUser = { email: '', full_name: '', role: 'nurse', password: '', patient_id: null }

/** "Daniel Reyes · SYN-00412 · born 2 Mar 1968": enough to tell two patients of the same
 * name apart before making one of them a portal account. */
function patientChoice(patient: AdminPatient): string {
  return [patient.full_name, patient.mrn, patient.date_of_birth && `born ${formatDate(patient.date_of_birth)}`]
    .filter(Boolean)
    .join(' · ')
}

function AddUserForm({
  onAdded,
  onCancel,
}: {
  onAdded: (user: AdminUser) => void
  onCancel: () => void
}) {
  const text = useText()
  const [details, setDetails] = useState<NewUser>(EMPTY_USER)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  // The patients to pick from, loaded once Patient is chosen.
  const [patients, setPatients] = useState<AdminPatient[] | null>(null)
  const set = (field: keyof NewUser) => (value: string) =>
    setDetails((current) => ({ ...current, [field]: value }))
  const forPatient = details.role === 'patient'
  // The form opens where the admin types first.
  const nameInput = useRef<HTMLInputElement>(null)
  useEffect(() => nameInput.current?.focus(), [])

  useEffect(() => {
    if (!forPatient || patients !== null) return
    api.patients().then(setPatients, (caught: unknown) => setError(errorMessage(caught)))
  }, [forPatient, patients])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSending(true)
    try {
      // Only a portal account carries a patient; the backend refuses one on any other role.
      const { patient_id: patientId, ...staff } = details
      onAdded(await api.addUser(forPatient ? { ...staff, patient_id: patientId } : staff))
    } catch (caught: unknown) {
      setError(errorMessage(caught))
    } finally {
      setSending(false)
    }
  }

  return (
    <form className="admin-add" aria-label="Add a user" onSubmit={submit}>
      <h3 className="overline">Add a user</h3>
      <div className="admin-add__fields">
        <Field label="Full name" required>
          {(control) => (
            <input {...control} ref={nameInput} value={details.full_name} maxLength={200}
              onChange={(event) => set('full_name')(event.target.value)} />
          )}
        </Field>
        <Field label="Email" required>
          {(control) => (
            <input {...control} type="email" value={details.email} maxLength={254}
              onChange={(event) => set('email')(event.target.value)} />
          )}
        </Field>
        <Field label="Role" required>
          {(control) => (
            <select {...control} value={details.role}
              onChange={(event) => set('role')(event.target.value as Role)}>
              <option value="nurse">{text.roles.nurse}</option>
              <option value="clinician">{text.roles.clinician}</option>
              <option value="admin">Admin</option>
              <option value="patient">{text.roles.patient}</option>
            </select>
          )}
        </Field>
        <Field label="Initial password" hint="At least 12 characters; only its hash is stored." required>
          {(control) => (
            <input {...control} type="password" autoComplete="new-password" minLength={12}
              maxLength={1024} value={details.password}
              onChange={(event) => set('password')(event.target.value)} />
          )}
        </Field>
        {forPatient && (
          <div className="admin-add__wide">
            <Field label="Patient" hint="The account reads this patient's record only; one per patient." required>
              {(control) => (
                <select {...control} value={details.patient_id ?? ''}
                  onChange={(event) =>
                    setDetails((current) => ({ ...current, patient_id: Number(event.target.value) || null }))}>
                  <option value="">{patients === null ? 'Loading patients…' : 'Choose a patient'}</option>
                  {(patients ?? []).map((patient) => (
                    <option key={patient.id} value={patient.id}>{patientChoice(patient)}</option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="admin-add__actions">
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={sending}>
          Add user
        </Button>
      </div>
    </form>
  )
}

// --- patient access ------------------------------------------------------------------

function PatientAccessCard({ users, onAudited }: { users: AdminUser[]; onAudited: () => void }) {
  const [patients, setPatients] = useState<AdminPatient[] | null>(null)
  const [patientId, setPatientId] = useState<number | null>(null)
  const [staff, setStaff] = useState<StaffAccess[] | null>(null)
  const [chosenUser, setChosenUser] = useState('')
  const [error, setError] = useState<string | null>(null)
  // The staff row whose Remove is waiting on the confirm dialog.
  const [removing, setRemoving] = useState<StaffAccess | null>(null)
  // Granting empties the picker, which disables Grant access, and removing takes the
  // row's Remove button away: both drop focus. Say what changed and focus the picker.
  const [announcement, setAnnouncement] = useState('')
  const addStaff = useRef<HTMLSelectElement>(null)

  useEffect(() => {
    api.patients().then(setPatients, (caught: unknown) => setError(errorMessage(caught)))
  }, [])

  useEffect(() => {
    if (patientId === null) return
    let live = true
    setStaff(null)
    api.staffWithAccess(patientId).then(
      (rows) => live && setStaff(rows),
      (caught: unknown) => live && setError(errorMessage(caught)),
    )
    return () => {
      live = false
    }
  }, [patientId])

  const patientName = patients?.find((p) => p.id === patientId)?.full_name ?? 'this patient'
  const assignedIds = new Set((staff ?? []).map((row) => row.user_id))
  // Only active nurses and clinicians: admins never reach records, and a portal account
  // reads its own patient through the portal, never by an assignment.
  const offered = users.filter((u) => u.is_active && (u.role === 'nurse' || u.role === 'clinician') && !assignedIds.has(u.id))

  async function grant() {
    if (patientId === null || chosenUser === '') return
    setError(null)
    try {
      const row = await api.grantAccess(patientId, Number(chosenUser))
      setStaff((rows) => [...(rows ?? []), row])
      setChosenUser('')
      onAudited()
      setAnnouncement(`${row.full_name} can now open ${patientName}.`)
      addStaff.current?.focus()
    } catch (caught: unknown) {
      setError(errorMessage(caught))
    }
  }

  async function remove(row: StaffAccess) {
    if (patientId === null) return
    setError(null)
    try {
      await api.removeAccess(patientId, row.user_id)
      setStaff((rows) => (rows ?? []).filter((r) => r.user_id !== row.user_id))
      onAudited()
      setAnnouncement(`${row.full_name} can no longer open ${patientName}.`)
      addStaff.current?.focus()
    } catch (caught: unknown) {
      setError(errorMessage(caught))
    }
  }

  return (
    <AdminCard title="Patient access" className="admin-access">
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      <div className="admin-access__pick">
        <Field label="Patient">
          {(control) => (
            <select {...control} value={patientId ?? ''}
              onChange={(event) => setPatientId(event.target.value ? Number(event.target.value) : null)}>
              <option value="">Choose a patient</option>
              {(patients ?? []).map((patient) => (
                <option key={patient.id} value={patient.id}>
                  {patient.full_name} · {patient.mrn}
                </option>
              ))}
            </select>
          )}
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
      {patientId !== null && staff === null && (
        <div className="admin-card__state">
          <StateMessage variant="loading" label="Loading staff" rows={2} />
        </div>
      )}
      {staff !== null && (
        <>
          {staff.length === 0 ? (
            <p className="admin-access__none">No staff have access to this patient yet.</p>
          ) : (
            <table className="data-table admin-table admin-access__staff">
              <thead>
                <tr>
                  <th scope="col">Staff</th>
                  <th scope="col">Since</th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {staff.map((row) => (
                  <tr key={row.user_id}>
                    <td>
                      {row.full_name} ({row.role})
                    </td>
                    <td className="num nowrap muted">{formatDate(row.since)}</td>
                    <td className="admin-table__action">
                      <Button variant="quiet" size="small" icon={UserMinus} aria-label={`Remove ${row.full_name}`}
                        onClick={() => setRemoving(row)}>
                        Remove
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="admin-access__grant">
            <Field label="Add staff">
              {(control) => (
                <select {...control} ref={addStaff} value={chosenUser}
                  onChange={(event) => setChosenUser(event.target.value)}>
                  <option value="">Choose a user</option>
                  {offered.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.role})
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Button icon={UserPlus} onClick={grant} disabled={chosenUser === ''}>
              Grant access
            </Button>
          </div>
        </>
      )}
      {patientId === null && <p className="admin-access__none">Choose a patient to see who can open their record.</p>}
      {removing && (
        <ConfirmDialog
          title="Remove access?"
          confirmLabel="Remove access"
          onConfirm={() => {
            setRemoving(null)
            void remove(removing)
          }}
          onCancel={() => setRemoving(null)}
        >
          {removing.full_name} will no longer be able to open {patientName}. You can grant
          access again at any time.
        </ConfirmDialog>
      )}
    </AdminCard>
  )
}

// --- recent audit events -------------------------------------------------------------

// What each audit action did, in the Action column. An action the screen does not know
// yet shows its code rather than nothing.
const ACTION_WORDS: Record<string, string> = {
  'fact.approved': 'Approved a fact',
  'fact.corrected': 'Corrected a fact',
  'fact.rejected': 'Rejected a fact',
  'conflict.resolved': 'Resolved a conflict',
  'conflict.dismissed': 'Dismissed a conflict',
  'conflict.reopened': 'Reopened a conflict',
  'summary.generated': 'Asked for a summary',
  'patient_overview.generated': 'Asked for a patient overview',
  'patient_overview.approved': 'Approved a patient overview',
  'document.hidden_from_portal': 'Hid a document from the patient',
  'document.shown_in_portal': 'Showed a document to the patient',
  'concern.raised': 'Sent a concern from the portal',
  'concern.answered': "Answered a patient's concern",
  'patient.created': 'Added a patient',
  'user.created': 'Added a user',
  'user.deactivated': 'Deactivated a user',
  'user.assigned': 'Gave a user access',
  'user.unassigned': "Removed a user's access",
}

// An admin's change to a user, with the user named ("Gave Priya Nair access"), when the
// entry carries the name. Every other action names no target: it would lead to clinical
// content, which the admin never sees.
const USER_ACTION_WORDS: Record<string, (name: string) => string> = {
  'user.created': (name) => `Added ${name} as a user`,
  'user.deactivated': (name) => `Deactivated ${name}`,
  'user.assigned': (name) => `Gave ${name} access`,
  'user.unassigned': (name) => `Removed ${name}'s access`,
}

/** The Action cell's words, or null for an action the screen does not know. */
function actionWords(event: AuditEvent): string | null {
  const named = USER_ACTION_WORDS[event.action]
  if (named && event.user_name) return named(event.user_name)
  return ACTION_WORDS[event.action] ?? null
}

/** The last ten events, newest first. A read-only table, so its rows take no hover tint
 * (proposal section 10). */
function AuditCard({ version }: { version: number }) {
  const [events, setEvents] = useState<AuditEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    api.recentAudit(10).then(
      (rows) => live && setEvents(rows),
      (caught: unknown) => live && setError(errorMessage(caught)),
    )
    return () => {
      live = false
    }
  }, [version])

  return (
    <AdminCard title="Recent audit events" className="admin-audit">
      {error && <div className="admin-card__notice"><Notice tone="error">{error}</Notice></div>}
      {events === null && !error && (
        <div className="admin-card__state">
          <StateMessage variant="loading" label="Loading events" />
        </div>
      )}
      {events?.length === 0 && <StateMessage variant="empty" art="timeline" title="Nothing has been recorded yet" />}
      {events && events.length > 0 && (
        <table className="data-table admin-table">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Actor</th>
              <th scope="col">Action</th>
              <th scope="col">Patient</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td className="num nowrap admin-audit__time">
                  <time dateTime={event.created_at}>{formatTime(event.created_at)}</time>
                </td>
                <td>{event.actor_name}</td>
                <td>
                  {actionWords(event) ?? <span className="mono">{event.action}</span>}
                </td>
                <td>
                  {event.patient_name ?? (
                    <>
                      <span className="admin-audit__none" aria-hidden="true">—</span>
                      <span className="visually-hidden">None</span>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </AdminCard>
  )
}

// --- helpers -------------------------------------------------------------------------

function byName(a: AdminUser, b: AdminUser): number {
  return a.full_name.localeCompare(b.full_name) || a.id - b.id
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
