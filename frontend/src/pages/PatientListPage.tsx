import { createPortal } from 'react-dom'
import { Fragment, memo, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  ArrowUpDown, CalendarDays, ChevronRight, FileWarning, GitCompareArrows, ListChecks, LoaderCircle, MessageCircleWarning, Search, Plus, UserRoundPlus,
  Users, X, type LucideIcon,
} from 'lucide-react'
import { ApiError, api, errorMessage, type Patient, type Sex } from '../api/client'
import { SavedContext } from '../savedContext'
import { SavePatient } from '../SavedPatients'
import { PatientBrief } from './PatientBrief'
import {
  Button, Card, Field, Notice, StateMessage, StatusLabel, Tip,
  summaryLabel, workCounts, type WorkCount,
  Select,
} from '../components'
import { ageAndSex, initials } from '../format'
import { useText } from '../preferences/context'
import type { Lane, OpenWork, WorkKind } from '../preferences/messages'
import { POLL_MS } from './DocumentsPage'
import { inLane, laneTotals, matchesPatient, type LaneTotal } from './worklist'
import { usePageTitle } from '../components/usePageTitle'
import './PatientListPage.css'

type WorkFilter = Lane | 'inbox' | 'concerns'

function inWorkFilter(patient: Patient, filter: WorkFilter): boolean {
  if (filter === 'concerns') return patient.open_concern_count > 0
  if (filter === 'inbox') {
    return patient.open_concern_count > 0 || inLane(patient, 'conflicts') ||
      inLane(patient, 'failed') || inLane(patient, 'facts')
  }
  return inLane(patient, filter)
}

/** Where focus goes once the screen has rendered the result of an action. */
type FocusTarget = { kind: 'create-button' } | { kind: 'patient'; id: number }

const PICKS = ['all', 'conflicts', 'facts', 'concerns', 'failed', 'reading'] as const
type Pick = typeof PICKS[number]

function compare(a: Patient, b: Patient, order: string) {
  const name = a.full_name.localeCompare(b.full_name) || a.id - b.id
  if (order === 'az' || order === 'za') return order === 'az' ? name : -name
  const left = a.latest_document_at
  const right = b.latest_document_at
  if (!left || !right) return Number(Boolean(right)) - Number(Boolean(left)) || name
  return (Date.parse(right) - Date.parse(left)) * (order === 'newest' ? 1 : -1) || name
}

// Let CSS reverse an in-flight transition. Measure the natural inner height so a
// delayed response, a retry or a change of width can retarget it without clipping.
function BriefRow({ open, children }: { open: boolean; children: ReactNode }) {
  const [present, setPresent] = useState(open)
  const panel = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const box = panel.current
    const inner = content.current
    if (!box || !inner) return
    if (open) {
      setPresent(true)
      if (typeof ResizeObserver === 'undefined') {
        box.style.height = 'auto'
        return
      }
      const measure = () => { box.style.height = inner.getBoundingClientRect().height + 'px' }
      measure()
      const observer = new ResizeObserver(measure)
      observer.observe(inner)
      return () => observer.disconnect()
    }

    box.style.height = '0px'
    const closing = box.getAnimations?.().find(a => 'transitionProperty' in a && a.transitionProperty === 'height')
    if (!closing) {
      setPresent(false)
      return
    }
    let current = true
    const remove = () => { if (current) setPresent(false) }
    void closing.finished.then(remove, remove)
    return () => { current = false }
  }, [open])

  if (!open && !present) return null
  return (
    <tr className="rounds-details" inert={!open} aria-hidden={!open}>
      <td colSpan={5}>
        <div className="rounds-slide" ref={panel}>
          <div className="rounds-content" ref={content}>{children}</div>
        </div>
      </td>
    </tr>
  )
}

const Wave = memo(function Wave() {
  return (
    <svg className="rounds-wave" viewBox="0 0 900 210" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="wave-ink">
          <stop stopColor="#76ded0" stopOpacity="0" />
          <stop offset=".45" stopColor="#76ded0" />
          <stop offset=".8" stopColor="#c0ede0" />
          <stop offset="1" stopColor="#76ded0" stopOpacity=".3" />
        </linearGradient>
      </defs>
      {Array.from({ length: 48 }, (_, i) => (
        <path key={i} fill="none" stroke="url(#wave-ink)" strokeWidth=".8" opacity=".32"
          d={`M0 ${146 + i*2} C215 ${65 + i*3} 235 ${242 - i*4} 445 ${106 + i*1.6} S690 ${24 + i*4} 920 ${118 - i*2.8}`} />
      ))}
    </svg>
  )
})

export default function PatientListPage() {
  const [patients, setPatients] = useState<Patient[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [focus, setFocus] = useState<FocusTarget | null>(null)
  const createButton = useRef<HTMLButtonElement>(null)
  const links = useRef(new Map<number, HTMLAnchorElement>())
  const text = useText()
  const words = text.patientList
  const labels = text.rounds
  const { ids } = useContext(SavedContext)
  const [params, setParams] = useSearchParams()
  const view = params.get('view')
  const all = view === 'all'
  const saved = view === 'saved'
  const [filter, setFilter] = useState<Pick>('all')
  const [query, setQuery] = useState('')
  const [period, setPeriod] = useState('any')
  const [order, setOrder] = useState('newest')
  // Rows close only by their own button. Null until this view's first row is known.
  const [opened, setOpened] = useState<ReadonlySet<number> | null>(null)
  const [previousView, setPreviousView] = useState(view)
  function resetFilters() {
    setFilter('all')
    setPeriod('any')
    setQuery('')
  }
  if (previousView !== view) {
    setPreviousView(view)
    resetFilters()
    setOpened(null)
    if (!focus) setAnnouncement('')
  }

  const queue = (patients ?? []).filter(p => saved ? ids.includes(p.id) :
    all || inWorkFilter(p, 'inbox') || inLane(p,'reading'))
  const lanes = laneTotals(queue)
  const title = all ? labels.directory : saved ? labels.savedTitle : labels.heading
  usePageTitle(title)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  const searching = query.trim() !== '' || period !== 'any'
  const matches = queue.filter(p => matchesPatient(p, query) && (period === 'any' ||
    (p.latest_document_at && new Date(p.latest_document_at).toDateString() ===
      (period === 'today' ? today : yesterday).toDateString())))
  const lane = queue.some(p => inWorkFilter(p, filter)) ? filter : 'all'
  if (lane !== filter) setFilter(lane)
  const shown = matches.filter(p => inWorkFilter(p, lane)).sort((a, b) => compare(a,b,order))
  // Remember which row started open, so a sort or a refresh cannot hand that to another.
  // On a change of list, wait for the render after the old search is cleared.
  if (previousView === view && opened === null && !all && shown.length > 0) setOpened(new Set([shown[0].id]))

  function toggleRow(id: number) {
    setOpened(current => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  // Bumped by Try again, to load the list again.
  const [loads, setLoads] = useState(0)

  useEffect(() => {
    let live = true
    api.assignedPatients().then(
      (list) => live && setPatients(list),
      (caught: unknown) => live && setError(errorMessage(caught)),
    )
    return () => {
      live = false
    }
  }, [loads])

  // While a document is Queued or Reading its counts can still change, so the list loads
  // again every POLL_MS until none is, as the Documents tab and workspace heading do
  // (decision `ymarwaha/023`).
  const reading = patients?.some((patient) => patient.reading_document_count > 0) ?? false
  useEffect(() => {
    if (!reading) return
    let live = true
    const timer = window.setInterval(() => {
      api.assignedPatients().then(
        (list) => live && setPatients(list),
        // A failed poll keeps the list on screen; the next tick asks again.
        () => undefined,
      )
    }, POLL_MS)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [reading])

  // The target is rendered only after the state change that names it, so focus moves
  // here, after the render, and not in the handler.
  useEffect(() => {
    if (focus === null) return
    if (focus.kind === 'create-button') createButton.current?.focus()
    else links.current.get(focus.id)?.focus()
    setFocus(null)
  }, [focus])

  function created(patient: Patient) {
    // The table sorts it into place. A new patient has no work yet and may not match a
    // search, so the filter and the search are cleared for its link to be in the table.
    setPatients((list) => [...(list ?? []), patient])
    resetFilters()
    setParams({ view: 'all' })
    setCreating(false)
    setAnnouncement(words.added(patient.full_name))
    setFocus({ kind: 'patient', id: patient.id })
  }

  const empty = patients?.length === 0
  const listed = patients !== null && patients.length > 0
  // The page's one primary action: in the title row, or inside the empty message.
  const createPatient = (
    <Button ref={createButton} variant="primary" icon={Plus} onClick={() => setCreating(true)}>
      {labels.add}
    </Button>
  )
  // The page's one status region says a result or, failing that, that nothing matches.
  const emptyMessage = searching ? words.noMatch : saved ? labels.noSaved : words.noWork
  const status = announcement || (listed && shown.length === 0 ? emptyMessage : '')

  return (
    <div className="patient-list-page">
      <header className="rounds-hero">
        <Wave />
        <div>
          {/* Share a grid cell so every list reserves the tallest translated title. */}
          <div className="rounds-title">
            {[labels.heading, labels.directory, labels.savedTitle].map(label =>
              label === title ? <h1 key={label}>{label}</h1> : <span key={label} aria-hidden="true">{label}</span>,
            )}
          </div>
          {queue.length > 0 && <SearchBox value={query} onChange={setQuery} />}
          {!empty && createPatient}
        </div>
      </header>
      <div className="rounds-sheet">
        {/* The page's one status region: tests and screen readers rely on there being one. */}
        <p className="visually-hidden" role="status">
          {status}
        </p>
        {queue.length > 0 && <p className="visually-hidden">{`${words.assigned} ${words.openWork(openWork(lanes))}`}</p>}
        {creating && (
          <CreatePatientDialog
            onCreated={created}
            onCancel={() => {
              setCreating(false)
              setFocus({ kind: 'create-button' })
            }}
          />
        )}
        {error && (
          <StateMessage
            variant="error"
            onRetry={() => {
              setError(null)
              setLoads((count) => count + 1)
            }}
          >
            {error}
          </StateMessage>
        )}
        {patients === null && !error && (
          <StateMessage variant="loading" label={words.loading} rows={6} />
        )}
        {empty && (
          <Card>
            <StateMessage variant="empty" art="patients" title={words.emptyTitle} action={!creating && createPatient}>
              {words.emptyText}
            </StateMessage>
          </Card>
        )}
        {listed && queue.length === 0 && (
          <StateMessage variant="empty" title={emptyMessage}
            action={<Link className="rounds-directory" to="/patients?view=all">{labels.directory}</Link>}>
            {words.assignedCount(patients.length)}
          </StateMessage>
        )}
        {queue.length > 0 && (
          <section aria-label={words.caption}>
            <div className="rounds-controls">
              <div role="group" className="rounds-picks" aria-label={words.lanes.label}>
                {PICKS.map(key => {
                  const count = matches.filter(p => inWorkFilter(p, key)).length
                  if ((key === 'failed' || key === 'reading') && !queue.some(p => inWorkFilter(p,key))) return null
                  return <button key={key} type="button" aria-pressed={lane === key}
                    disabled={key !== 'all' && key !== lane && count === 0}
                    onClick={() => { setFilter(lane === key ? 'all' : key) }}>
                    {key === 'all' || key === 'facts' ? labels[key] : text.workRail[key]} <span>{count}</span>
                  </button>
                })}
              </div>
              <div className="rounds-filters">
                <label>
                  <CalendarDays aria-hidden="true" size={15} />
                  <Select value={period} aria-label={labels.received} onChange={e => setPeriod(e.target.value)}>
                    {(['any','today','yesterday'] as const).map(key => <option key={key} value={key}>{labels[key]}</option>)}
                  </Select>
                </label>
                <label>
                  <ArrowUpDown aria-hidden="true" size={15} />
                  <Select value={order} aria-label={labels.sort} onChange={e => setOrder(e.target.value)}>
                    {(['newest','oldest','az','za'] as const).map(key => <option key={key} value={key}>{labels[key]}</option>)}
                  </Select>
                </label>
              </div>
            </div>
            <table className="rounds-compare">
              <caption className="visually-hidden">{words.caption}</caption>
              <thead>
                <tr>
                  <th>{words.columns.name.label}</th>
                  <th>{words.columns.needs.label}</th>
                  <th>{all ? words.columns.summary.label : labels.source}</th>
                  <th>{labels.received}</th>
                  <th><span className="visually-hidden">{labels.save}</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((patient) => {
                  const details = ageAndSex(patient, text)
                  const summary = summaryLabel(patient.summary_status, text)
                  const kind = PICKS.find((key): key is Exclude<Pick, 'all'> =>
                    key !== 'all' && (lane === 'all' || key === lane) && inWorkFilter(patient,key))
                  const preview = kind && patient.work_previews?.[kind]
                  const open = !!opened?.has(patient.id) && !!kind
                  const received = patient.latest_document_at ? new Date(patient.latest_document_at) : null
                  const day = received?.toDateString()
                  const label = kind && kind !== 'reading'
                    ? words.need[kind](workCounts(patient,text).find(item => item.kind === kind)!.count)
                    : text.workRail.reading
                  return (
                    <Fragment key={patient.id}>
                      <tr className={open ? 'rounds-open' : ''}>
                        <th scope="row">
                          <div className="rounds-person">
                            {kind ? <button className="rounds-reveal" type="button" aria-expanded={open}
                              aria-label={labels.details + ' ' + patient.full_name}
                              onClick={() => toggleRow(patient.id)}>
                              <ChevronRight size={18} aria-hidden="true" />
                            </button> : <span />}
                            <span className="rounds-initials" aria-hidden="true">{initials(patient.full_name)}</span>
                            <div>
                              <Link to={`/patients/${patient.id}`} ref={link => {
                                if (link) links.current.set(patient.id, link)
                                else links.current.delete(patient.id)
                              }}>{patient.full_name}</Link>
                              <small>{patient.mrn}{details && ' · ' + details}</small>
                            </div>
                          </div>
                        </th>
                        <td><NeedsCell patient={patient} lane={lane} /></td>
                        {all ? <td><span className="rounds-summary">{summary.words}</span></td> :
                          <td className="rounds-issue">
                            {kind && <span>{preview?.issue || label}</span>}
                            <small>{preview?.source ?? '—'}</small>
                          </td>}
                        <td>{received ? <time dateTime={patient.latest_document_at!} title={labels.uploaded + ' · ' + received.toLocaleString()}>
                          {day === today.toDateString() ? received.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                            : day === yesterday.toDateString() ? labels.yesterday : received.toLocaleDateString()}
                        </time> : <span aria-label={labels.missing}>—</span>}</td>
                        <td><SavePatient id={patient.id} name={patient.full_name} /></td>
                      </tr>
                      {kind && <BriefRow open={open}>
                        <PatientBrief key={kind + label} id={patient.id} kind={kind} label={label}
                          preview={preview?.issue ?? preview?.source} />
                      </BriefRow>}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
            {shown.length === 0 && <StateMessage variant="empty" art={searching ? 'search' : undefined}
              title={emptyMessage} action={searching && <Button onClick={resetFilters}>{labels.clear}</Button>} />}
          </section>
        )}
      </div>
    </div>
  )
}

const LANE_ICON: Record<Lane | WorkKind, LucideIcon> = {
  all: Users, facts: ListChecks, conflicts: GitCompareArrows, failed: FileWarning, reading: LoaderCircle,
  concerns: MessageCircleWarning,
}

// --- Needs attention -----------------------------------------------------------------------

/** What waits on a patient: a pill for each kind of work above zero, and a quiet dash
 * (read as "Nothing waiting") when there is none, so no row says "0". */
function NeedsCell({ patient, lane }: { patient: Patient; lane: Pick }) {
  const text = useText()
  const items = workCounts(patient, text).filter((item) => item.count > 0)
    .sort((a,b) => a.kind === lane ? -1 : b.kind === lane ? 1 : PICKS.indexOf(a.kind) - PICKS.indexOf(b.kind))
  if ((lane === 'reading' || items.length === 0) && patient.reading_document_count > 0) return <span>{text.workRail.reading}</span>
  if (items.length === 0) {
    return (
      <span className="patient-list__clear">
        <span aria-hidden="true">—</span>
        <span className="visually-hidden">{text.patientList.nothingWaiting}</span>
      </span>
    )
  }
  return (
    <span className="need-list">
      {items.map((item, index) => (
        <WorkPill key={item.kind} item={item} patient={patient} full={index === 0} />
      ))}
    </span>
  )
}

// The first available issue is written out. Other counts retain the compact icon,
// and the failed-document action always identifies its patient.
function WorkPill({ item, patient, full }: { item: WorkCount; patient: Patient; full: boolean }) {
  const words = useText().patientList
  const phrase = words.need[item.kind](item.count)
  const failedOf = item.kind === 'failed' ? patient : null
  const name = failedOf ? words.failedFor(item.count, failedOf.full_name) : phrase
  const Icon = LANE_ICON[item.kind]
  const className = ['need', 'has-tip', full && 'need--full', failedOf && 'need--link'].filter(Boolean).join(' ')
  const pill = (
    <>
      <StatusLabel tone={item.tone ?? 'neutral'} icon={Icon}>
        <span className="need__count" aria-hidden="true">{item.count}</span>
        <span className="need__words" aria-hidden="true">{phrase}</span>
        <span className="visually-hidden">{name}</span>
      </StatusLabel>
      {!full && <Tip placement="start">{phrase}</Tip>}
    </>
  )
  return failedOf ? (
    <Link to={`/patients/${failedOf.id}/documents`} className={className}>
      {pill}
    </Link>
  ) : (
    <span className={className}>{pill}</span>
  )
}

function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const text = useText()
  const input = useRef<HTMLInputElement>(null)
  // Listen before paint, so the shortcut works as soon as the box is visible.
  useLayoutEffect(() => {
    function focusSearch(event: globalThis.KeyboardEvent) {
      if (event.key !== '/' || event.defaultPrevented || event.isComposing ||
          event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      const target = event.target
      if (target instanceof HTMLElement &&
          (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]'))) return
      if (document.querySelector('[aria-modal="true"], dialog[open]')) return
      event.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    document.addEventListener('keydown', focusSearch)
    return () => document.removeEventListener('keydown', focusSearch)
  }, [])

  return (
    <div className="search-box worklist__search">
      <Search aria-hidden="true" focusable="false" size={16} />
      <input
        ref={input}
        type="search"
        aria-label={text.patientList.search}
        aria-keyshortcuts="/"
        placeholder={text.patientList.search}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.preventDefault()
            onChange('')
          }
        }}
      />
      {value ? (
        <button
          type="button"
          className="worklist__clear"
          aria-label={text.clearSearch}
          onClick={() => {
            onChange('')
            input.current?.focus()
          }}
        >
          <X aria-hidden="true" focusable="false" size={14} />
        </button>
      ) : <kbd aria-hidden="true">/</kbd>}
    </div>
  )
}

/** The work open across the list, for the visually hidden sentence
 * (`text.patientList.openWork`): the same totals the tiles show. */
function openWork(lanes: LaneTotal[]): OpenWork {
  const count = (lane: Lane) => lanes.find((total) => total.lane === lane)?.count ?? 0
  return { facts: count('facts'), conflicts: count('conflicts'), failed: count('failed'), reading: count('reading') }
}

// --- Create patient --------------------------------------------------------------------

interface Draft {
  mrn: string
  fullName: string
  /** `YYYY-MM-DD`, or '' when not given. */
  dateOfBirth: string
  sex: Sex | ''
}

const EMPTY: Draft = { mrn: '', fullName: '', dateOfBirth: '', sex: '' }

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])'

/** **Create patient** as a modal form over the list: MRN and full name, then date of
 * birth and sex side by side. It is a `role="dialog"` with `aria-modal`, like
 * `ConfirmDialog`, that keeps Tab inside itself and treats Escape as Cancel; focus
 * opens on MRN and the page puts it back on **Create patient** on Cancel. A taken MRN
 * (409) or a blank required value is shown on its field, with focus there; any other
 * refusal is shown above the buttons, with focus on **Create patient**, as decision
 * `raggarwal24/010` asks. */
function CreatePatientDialog({
  onCreated,
  onCancel,
}: {
  onCreated: (patient: Patient) => void
  onCancel: () => void
}) {
  const text = useText()
  const words = text.patientList
  const titleId = useId()
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [mrnError, setMrnError] = useState<string | null>(null)
  const [nameError, setNameError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Keep submit focusable for error recovery. The ref blocks repeat submissions before the next render.
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const dialog = useRef<HTMLDivElement>(null)
  const mrnInput = useRef<HTMLInputElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  const set = <K extends keyof Draft>(field: K) => (value: Draft[K]) =>
    setDraft((current) => ({ ...current, [field]: value }))

  // The form opens where the user will type first.
  useEffect(() => mrnInput.current?.focus(), [])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (!sending.current) onCancel()
      return
    }
    if (event.key !== 'Tab' || !dialog.current) return
    const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
    const firstItem = items[0]
    const lastItem = items[items.length - 1]
    if (event.shiftKey && document.activeElement === firstItem) {
      event.preventDefault()
      lastItem.focus()
    } else if (!event.shiftKey && document.activeElement === lastItem) {
      event.preventDefault()
      firstItem.focus()
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending.current) return
    const mrn = draft.mrn.trim()
    const fullName = draft.fullName.trim()
    setMrnError(mrn ? null : words.form.enterMrn)
    setNameError(fullName ? null : words.form.enterName)
    setError(null)
    if (!mrn) return mrnInput.current?.focus()
    if (!fullName) return nameInput.current?.focus()

    sending.current = true
    setBusy(true)
    try {
      onCreated(
        await api.createPatient({
          mrn,
          full_name: fullName,
          date_of_birth: draft.dateOfBirth || null,
          sex: draft.sex || null,
        }),
      )
    } catch (caught: unknown) {
      // The backend's only 409 here is a taken MRN.
      if (caught instanceof ApiError && caught.status === 409) {
        setMrnError(caught.message)
        mrnInput.current?.focus()
      } else {
        setError(errorMessage(caught))
        submitButton.current?.focus()
      }
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return createPortal(
    <div className="dialog-backdrop">
      <div
        ref={dialog}
        className="dialog create-patient"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
      >
        <div className="create-patient__actions">
          <UserRoundPlus size={36} aria-hidden="true" />
          <button type="button" onClick={onCancel} disabled={busy} aria-label={text.rounds.close}><X size={19} aria-hidden="true" /></button>
        </div>
        <h2 id={titleId}>{words.create}</h2>
        <form aria-label={words.create} onSubmit={submit} noValidate aria-busy={busy}>
          <Field label={words.form.mrn} error={mrnError ?? undefined} required>
            {(control) => (
              <input {...control} ref={mrnInput} className="mono" value={draft.mrn} maxLength={32}
                autoComplete="off" onChange={(event) => set('mrn')(event.target.value)} />
            )}
          </Field>
          <Field label={words.form.fullName} error={nameError ?? undefined} required>
            {(control) => (
              <input {...control} ref={nameInput} value={draft.fullName} maxLength={200}
                autoComplete="off" onChange={(event) => set('fullName')(event.target.value)} />
            )}
          </Field>
          <div className="create-patient__pair">
            <Field label={words.form.dateOfBirth}>
              {(control) => (
                <input {...control} type="date" value={draft.dateOfBirth} max={today()}
                  onChange={(event) => set('dateOfBirth')(event.target.value)} />
              )}
            </Field>
            <Field label={words.form.sex}>
              {(control) => (
                <Select {...control} value={draft.sex}
                  onChange={(event) => set('sex')(event.target.value as Sex | '')}>
                  <option value="">{text.notKnown}</option>
                  {(Object.keys(text.sex) as Sex[]).map((sex) => (
                    <option key={sex} value={sex}>
                      {text.sex[sex]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="dialog__actions">
            <small>{text.rounds.synthetic}</small>
            <Button onClick={onCancel} disabled={busy}>{text.cancel}</Button>
            <Button ref={submitButton} type="submit" variant="primary" aria-disabled={busy}>
              {busy ? text.rounds.adding : words.create}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}

// --- helpers -------------------------------------------------------------------------

/** Today as `YYYY-MM-DD` in the user's time zone: the latest date of birth allowed. */
function today(): string {
  return new Date().toLocaleDateString('en-CA')
}
