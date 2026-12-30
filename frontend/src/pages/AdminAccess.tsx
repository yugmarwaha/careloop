import { useEffect, useRef, useState } from 'react'
import { Check, LoaderCircle, Plus, ShieldCheck } from 'lucide-react'
import { api, errorMessage, type AdminPatient, type AdminUser } from '../api/client'
import { ConfirmDialog, StateMessage, Select } from '../components'
import { useText } from '../preferences/context'
import { AdminToast } from './AdminToast'
import { matchesPatient } from './worklist'
import './AdminAccess.css'

// One assignments request per visible patient. Keep both requests and cell count bounded.
const ROWS = 10
const COLUMNS = 20

type Staff = AdminUser & { label: string }

function clinicalStaff(users: AdminUser[]): Staff[] {
  const staff = users.filter(user => user.role === 'nurse' || user.role === 'clinician')
  const names = new Map<string, number>()
  for (const user of staff) names.set(user.full_name, (names.get(user.full_name) ?? 0) + 1)
  return staff.map(user => ({
    ...user,
    label: names.get(user.full_name) === 1 ? user.full_name : `${user.full_name} · ${user.email}`,
  }))
}

export default function AdminAccess() {
  const text = useText()
  const words = text.accessMatrix
  const [data, setData] = useState<{ patients: AdminPatient[], staff: Staff[] }>()
  const [failure, setFailure] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    Promise.all([api.patients(), api.users()]).then(
      ([patients, users]) => { if (current) setData({ patients, staff: clinicalStaff(users) }) },
      caught => { if (current) setFailure(errorMessage(caught)) },
    )
    return () => { current = false }
  }, [attempt])

  return (
    <div className="access-matrix">
      <h1>{text.navAccess}</h1>
      <p>{words.description}</p>
      {failure ? (
        <StateMessage variant="error" onRetry={() => { setFailure(''); setAttempt(attempt + 1) }}>
          {failure}
        </StateMessage>
      ) : !data ? <StateMessage variant="loading" label={words.loading} />
        : !data.patients.length || !data.staff.length ? (
          <div className="access-card access-empty">
            <ShieldCheck aria-hidden />
            <h2>{data.patients.length ? words.noStaff : text.patientList.emptyTitle}</h2>
            {!data.patients.length && words.empty}
          </div>
        ) : <Matrix {...data} />}
    </div>
  )
}

function Matrix({ patients, staff }: { patients: AdminPatient[], staff: Staff[] }) {
  const text = useText()
  const words = text.accessMatrix
  const [query, setQuery] = useState('')
  const [start, setStart] = useState(0)
  const [column, setColumn] = useState(0)
  const [saving, setSaving] = useState(false)
  const [notice, announce] = useState('')
  const grid = useRef<HTMLDivElement>(null)
  const matches = query ? patients.filter(patient => matchesPatient(patient, query)) : patients
  const columns = staff.slice(column, column + COLUMNS)

  function pager(label: string, total: number, size: number, first: number, move: (i: number) => void) {
    return (
      <label>{label}
        <Select disabled={saving} value={first} onChange={event => {
          move(Number(event.target.value))
          if (grid.current) {
            grid.current.scrollTop = 0
            grid.current.scrollLeft = 0
          }
        }}>
          {!total && <option value={0}>0</option>}
          {Array.from({ length: Math.ceil(total / size) }, (_, i) => (
            <option key={i} value={i * size}>{i * size + 1}–{Math.min((i + 1) * size, total)} / {total}</option>
          ))}
        </Select>
      </label>
    )
  }

  return (
    <>
      <AdminToast message={notice} onDismiss={() => announce('')} />
      <div className="access-card">
        <div className="access-legend">
          <span><Check aria-hidden />{words.assigned}</span>
          <span><Plus aria-hidden />{words.grant}</span>
          {patients.length > ROWS && (
            <input type="search" aria-label={text.patientList.search} placeholder={text.patientList.search}
              disabled={saving} value={query} onChange={event => {
                setQuery(event.target.value)
                setStart(0)
                if (grid.current) grid.current.scrollTop = 0
              }} />
          )}
          {/* Shown for the whole directory's size, so a search never moves the controls. */}
          {(patients.length > ROWS || staff.length > COLUMNS) && (
            <div className="access-pagers">
              {patients.length > ROWS && pager(text.navPatients, matches.length, ROWS, start, setStart)}
              {staff.length > COLUMNS && pager(words.staff, staff.length, COLUMNS, column, setColumn)}
            </div>
          )}
        </div>
        {/* Stays mounted without matches, so the columns and sideways scroll survive a search. */}
        <div ref={grid} className="access-grid" tabIndex={0} role="region" aria-label={words.grid}>
          <table>
            <thead>
              <tr>
                <th scope="col">{text.roles.patient}</th>
                {columns.map(user => (
                  <th key={user.id} scope="col">
                    <div className="access-identity">{user.label}</div>
                    <small>{text.roles[user.role]}{!user.is_active && ' · ' + words.inactive}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!matches.length && (
                <tr>
                  <td colSpan={columns.length + 1}><div className="access-none">{text.patientList.noMatch}</div></td>
                </tr>
              )}
              {matches.slice(start, start + ROWS).map(patient => (
                <PatientRow key={patient.id} patient={patient} staff={columns}
                  saving={saving} setSaving={setSaving} announce={announce} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

function PatientRow({ patient, staff, saving, setSaving, announce }: {
  patient: AdminPatient
  staff: Staff[]
  saving: boolean
  setSaving: (busy: boolean) => void
  announce: (message: string) => void
}) {
  const text = useText()
  const words = text.accessMatrix
  const [assigned, setAssigned] = useState<Set<number>>()
  const [failure, setFailure] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [confirm, setConfirm] = useState<Staff>()
  const [pending, setPending] = useState<number>()
  const heading = useRef<HTMLTableCellElement>(null)
  const patientLabel = `${patient.full_name} · ${patient.mrn}`

  useEffect(() => {
    let current = true
    api.staffWithAccess(patient.id).then(
      users => { if (current) setAssigned(new Set(users.map(user => user.user_id))) },
      caught => { if (current) setFailure(errorMessage(caught)) },
    )
    return () => { current = false }
  }, [patient.id, attempt])

  async function change(user: Staff) {
    if (saving || !assigned) return
    const remove = assigned.has(user.id)
    if (!remove && !user.is_active) return
    setConfirm(undefined)
    setPending(user.id)
    setSaving(true)
    announce('')
    try {
      const next = new Set(assigned)
      if (remove) {
        await api.removeAccess(patient.id, user.id)
        next.delete(user.id)
      } else {
        const assignment = await api.grantAccess(patient.id, user.id)
        next.add(assignment.user_id)
      }
      setAssigned(next)
      announce((remove ? words.removed : words.granted)(user.label, patient.full_name))
      if (!user.is_active) heading.current?.focus({ preventScroll: true })
    } catch (caught) {
      // A conflicting write or a lost response leaves the whole row uncertain.
      setAssigned(undefined)
      setFailure(errorMessage(caught))
      heading.current?.focus({ preventScroll: true })
    } finally {
      setSaving(false)
      setPending(undefined)
    }
  }

  return (
    <tr>
      <th scope="row" tabIndex={-1} ref={heading}>
        {patient.full_name}<small>{patient.mrn}</small>
      </th>
      {!assigned ? (
        <td colSpan={staff.length}>
          {failure ? (
            <div role="alert" className="access-row-state">
              <small>{failure}</small>
              <button onClick={() => {
                heading.current?.focus({ preventScroll: true })
                setFailure('')
                setAttempt(attempt + 1)
              }}>{text.tryAgain}</button>
            </div>
          ) : <small className="access-row-state">{words.loading}</small>}
        </td>
      ) : staff.map(user => {
        const checked = assigned.has(user.id)
        const label = [checked ? words.remove : words.grant, user.label, patientLabel].join(' · ')
        return (
          <td key={user.id}>
            {checked || user.is_active ? (
              <button title={label} aria-label={label} aria-disabled={saving}
                aria-busy={pending === user.id} className={checked ? 'is-assigned' : ''}
                onClick={event => {
                  if (saving) return
                  event.currentTarget.focus()
                  if (checked) setConfirm(user)
                  else void change(user)
                }}>
                {pending === user.id ? <LoaderCircle aria-hidden /> : checked ? <Check aria-hidden /> : <Plus aria-hidden />}
              </button>
            ) : '—'}
          </td>
        )
      })}
      {confirm && (
        <ConfirmDialog title={words.confirm} confirmLabel={words.remove} cancelLabel={text.cancel}
          onConfirm={() => void change(confirm)} onCancel={() => setConfirm(undefined)}>
          <span className="access-confirm">{words.question(confirm.label, patient.full_name, patient.mrn)}</span>
        </ConfirmDialog>
      )}
    </tr>
  )
}
