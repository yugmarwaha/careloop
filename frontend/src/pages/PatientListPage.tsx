import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import {
  ArrowRight, ChevronRight, FileWarning, GitCompareArrows, ListChecks, LoaderCircle, MessageCircleWarning, Search, UserPlus,
  Users, X, type LucideIcon,
} from 'lucide-react'
import { ApiError, api, errorMessage, type Patient, type Sex, type SummaryState } from '../api/client'
import { useAuth } from '../auth/context'
import {
  Button, Card, Field, Notice, PageHeading, SortHeader, StateMessage, StatusLabel, Tip,
  summaryLabel, useSortedRows, workCounts, type SortState, type Tone, type WorkCount,
} from '../components'
import { ageAndSex, initials } from '../format'
import { useText } from '../preferences/context'
import type { Lane, OpenWork, PatientColumn, WorkKind } from '../preferences/messages'
import { POLL_MS } from './DocumentsPage'
import { inLane, laneTotals, matchesPatient, startHere, type LaneTotal, type StartHere } from './worklist'
import './PatientListPage.css'

/** Where focus goes once the screen has rendered the result of an action. */
type FocusTarget = { kind: 'create-button' } | { kind: 'patient'; id: number }

/** Mock-up 1, at `/patients`: the clinician's or nurse's worklist. From the top:
 *
 * - The title row: "My patients", how many are assigned, and **Create patient**, the
 *   page's one primary action. Creating opens a modal form; the new patient joins the
 *   list here, with focus on their link, rather than opening the workspace (decision
 *   `dgupta57/024`), and the filter and search are cleared so that link is in the table.
 * - **Start here**: one slim strip naming the patient to open first for this role, the
 *   work they have as pills, and a link to the tab where it is done (`startHere`).
 * - The lane tiles: All, Facts, Conflicts, Failed and Reading, each a toggle button
 *   (`aria-pressed`) with its total, how many patients carry it and a bar of that share.
 *   They are the table's filter; pressing the pressed one shows everyone again.
 * - The table card: a search by name or MRN and a line saying what is shown and in what
 *   order, then one dense row per patient (name, age, sex and MRN; a pill per kind of work
 *   above zero; the summary's status). The name is the row's link and one tab stop; a
 *   Failed pill links to the Documents tab (decision `ymarwaha/023`).
 *
 * The rules (lanes, Start here, search) are plain functions in `./worklist.ts`, worked
 * out from the counts the list already has. A visually hidden sentence says every open
 * count in one place for screen readers, unread documents included (decision
 * `sbhargava24/028`); it is not a live region, so polling does not read it again.
 * Every word is in `text.patientList` and the shared work words, in English or Spanish. */
export default function PatientListPage() {
  const [patients, setPatients] = useState<Patient[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [focus, setFocus] = useState<FocusTarget | null>(null)
  const createButton = useRef<HTMLButtonElement>(null)
  const links = useRef(new Map<number, HTMLAnchorElement>())
  const { rows, sort, sortBy } = useSortedRows(patients ?? NO_PATIENTS, COMPARE, BY_NAME)
  const text = useText()
  const words = text.patientList
  const { session } = useAuth()
  const role = session.status === 'signed-in' ? session.user.role : null
  const [chosenLane, setChosenLane] = useState<Lane>('all')
  const [query, setQuery] = useState('')
  const lanes = patients ? laneTotals(patients) : []
  // A lane that empties while it is pressed (a review elsewhere, a reload) falls back to
  // All, so a filter never hides every row behind a tile that now says 0.
  const lane: Lane = lanes.some((total) => total.lane === chosenLane && total.patients > 0) ? chosenLane : 'all'
  const shown = rows.filter((patient) => inLane(patient, lane) && matchesPatient(patient, query))
  const searching = query.trim() !== ''
  const first = patients && role ? startHere(patients, role) : null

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
    setChosenLane('all')
    setQuery('')
    setCreating(false)
    setAnnouncement(words.added(patient.full_name))
    setFocus({ kind: 'patient', id: patient.id })
  }

  const empty = patients?.length === 0
  const listed = patients !== null && patients.length > 0
  // The page's one primary action: in the title row, or inside the empty message.
  const createPatient = (
    <Button ref={createButton} variant="primary" icon={UserPlus} onClick={() => setCreating(true)}>
      {words.create}
    </Button>
  )
  // The page's one status region says a result or, failing that, that nothing matches.
  const status = announcement || (listed && shown.length === 0 ? words.noMatch : '')

  return (
    <div className="patient-list-page">
      <header className="worklist-title">
        <PageHeading title={words.heading} subtitle={listed ? words.assignedCount(patients.length) : words.assigned} />
        {!empty && createPatient}
      </header>
      {/* The page's one status region: tests and screen readers rely on there being one. */}
      <p className="visually-hidden" role="status">
        {status}
      </p>
      {listed && <p className="visually-hidden">{`${words.assigned} ${words.openWork(openWork(lanes))}`}</p>}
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
      {first && <StartHereStrip first={first} />}
      {listed && (
        <LaneTiles
          totals={lanes}
          lane={lane}
          everyone={patients.length}
          onChoose={(next) => setChosenLane(next === lane ? 'all' : next)}
        />
      )}
      {listed && (
        <section className="card card--flush worklist" aria-label={words.caption}>
          <div className="worklist__toolbar">
            <SearchBox value={query} onChange={setQuery} />
            <p className="worklist__shown">
              {lane !== 'all' && `${words.onlyWith[lane]} `}
              {searching && `${words.matching(query.trim())} `}
              {words.sortedBy(shown.length, words.columns[sort.key].by, words.columns[sort.key][sort.direction])}
            </p>
          </div>
          <table className="data-table data-table--interactive patient-list">
            <caption className="visually-hidden">{words.caption}</caption>
            <thead>
              <tr>
                {COLUMNS.map((key) => (
                  <SortHeader
                    key={key}
                    label={words.columns[key].label}
                    sortKey={key}
                    sort={sort}
                    onSort={sortBy}
                  />
                ))}
                {/* The chevron's column has no name: the chevron is decoration. */}
                <th aria-hidden="true" className="patient-list__go" />
              </tr>
            </thead>
            <tbody>
              {shown.map((patient) => {
                const details = ageAndSex(patient, text)
                const summary = summaryLabel(patient.summary_status, text)
                return (
                  <tr key={patient.id}>
                    <th scope="row" className="patient-list__name">
                      <span className="patient-list__avatar" aria-hidden="true">{initials(patient.full_name)}</span>
                      <span className="patient-list__who">
                        <Link
                          to={`/patients/${patient.id}`}
                          className="data-table__row-link"
                          ref={(link) => {
                            if (link) links.current.set(patient.id, link)
                            else links.current.delete(patient.id)
                          }}
                        >
                          {patient.full_name}
                        </Link>
                        <span className="patient-list__meta">
                          {details && (
                            <>
                              <span>{details}</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span className="mono">{patient.mrn}</span>
                        </span>
                      </span>
                    </th>
                    <td className="patient-list__needs">
                      <NeedsCell patient={patient} />
                    </td>
                    <td className="patient-list__summary">
                      <StatusLabel tone={summary.tone}>{summary.words}</StatusLabel>
                    </td>
                    <td className="patient-list__go" aria-hidden="true">
                      <ChevronRight size={18} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {shown.length === 0 && <StateMessage variant="empty" art="search" title={words.noMatch} />}
        </section>
      )}
    </div>
  )
}

// --- Icons and tones -----------------------------------------------------------------------

/** One icon per kind of work, the same on the tiles, the pills and the workspace's tabs
 * (checklist for facts, compare arrows for conflicts, file-warning for a failed file),
 * so a kind is known by its shape as well as its colour (proposal section 2, "Icons").
 * A patient's concern has a pill and no tile; its icon is the one the Facts tab's
 * "Patient concern" label uses. */
const LANE_ICON: Record<Lane | WorkKind, LucideIcon> = {
  all: Users, facts: ListChecks, conflicts: GitCompareArrows, failed: FileWarning, reading: LoaderCircle,
  concerns: MessageCircleWarning,
}

/** A tile's icon and bar take its work's tone from `workCounts` (ai for facts, caution for
 * conflicts and failed), reading is system activity, and All is neutral. */
const LANE_TONE: Record<Lane, Tone> = {
  all: 'neutral', facts: 'ai', conflicts: 'caution', failed: 'caution', reading: 'info',
}

// --- Needs attention -----------------------------------------------------------------------

/** What waits on a patient: a pill for each kind of work above zero, and a quiet dash
 * (read as "Nothing waiting") when there is none, so no row says "0". */
function NeedsCell({ patient }: { patient: Patient }) {
  const text = useText()
  const items = workCounts(patient, text).filter((item) => item.count > 0)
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
      {items.map((item) => (
        <WorkPill key={item.kind} item={item} patient={patient} />
      ))}
    </span>
  )
}

/** One kind of work as an icon pill in its tone. In a row (`patient` given) it shows the
 * count, with the words in a tip, and under 640 px (no hover) the words in its place;
 * a Failed pill is a link to the patient's Documents tab and its name says whose it is
 * ("1 failed document for Ravi Shah"), so a list of links still makes sense (decision
 * `ymarwaha/023`). On the Start here strip (no `patient`) it always shows its words and
 * is not a link. The count and the words that stand in for it are `aria-hidden`, and a
 * visually hidden span holds the one name screen readers hear, so nothing is read twice. */
function WorkPill({ item, patient }: { item: WorkCount; patient?: Patient }) {
  const words = useText().patientList
  const phrase = words.need[item.kind](item.count)
  // The patient a Failed pill links to; null for every other pill and on the strip.
  const failedOf = patient !== undefined && item.kind === 'failed' ? patient : null
  const name = failedOf ? words.failedFor(item.count, failedOf.full_name) : phrase
  const Icon = LANE_ICON[item.kind]
  const className = ['need', 'has-tip', patient === undefined && 'need--full', failedOf && 'need--link'].filter(Boolean).join(' ')
  const pill = (
    <>
      <StatusLabel tone={item.tone ?? 'neutral'} icon={Icon}>
        <span className="need__count" aria-hidden="true">{item.count}</span>
        <span className="need__words" aria-hidden="true">{phrase}</span>
        <span className="visually-hidden">{name}</span>
      </StatusLabel>
      {patient !== undefined && <Tip placement="start">{phrase}</Tip>}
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

// --- Lane tiles and search -----------------------------------------------------------------

/** The lane tiles: one toggle button per lane, its icon and short name over its total,
 * how many patients carry it and a thin bar of that share of the list; the full name is
 * in a tip. `aria-pressed` says which filter is on; a lane no patient is in is disabled,
 * since it would empty the table. A button's name is its short word, its total and, for
 * a lane, how many patients carry it ("Conflicts 4 in 3 patients"); the bar is drawn
 * only. */
function LaneTiles({
  totals,
  lane,
  everyone,
  onChoose,
}: {
  totals: LaneTotal[]
  lane: Lane
  everyone: number
  onChoose: (lane: Lane) => void
}) {
  const words = useText().patientList.lanes
  return (
    <div className="lane-tiles" role="group" aria-label={words.label}>
      {totals.map((total) => {
        const Icon = LANE_ICON[total.lane]
        const none = total.lane !== 'all' && total.patients === 0
        const share = everyone > 0 ? Math.round((total.patients / everyone) * 100) : 0
        return (
          <button
            key={total.lane}
            type="button"
            className={`lane-tile lane-tile--${none ? 'neutral' : LANE_TONE[total.lane]} has-tip`}
            aria-pressed={lane === total.lane}
            disabled={none}
            onClick={() => onChoose(total.lane)}
          >
            {/* The spaces keep the button's name readable: a name from content does not
                add them between spans. */}
            <span className="lane-tile__label">
              <Icon className="lane-tile__icon" aria-hidden="true" focusable="false" size={14} />
              {words.short[total.lane]}
            </span>{' '}
            <span className="lane-tile__count">{total.count}</span>
            {total.lane !== 'all' && <span className="lane-tile__across"> {words.across(total.patients)}</span>}
            <span className="lane-tile__bar" aria-hidden="true">
              <span style={{ width: `${share}%` }} />
            </span>
            <Tip placement="start">{words.names[total.lane]}</Tip>
          </button>
        )
      })}
    </div>
  )
}

/** A search over the list by name or MRN, ignoring case and accents (`matchesPatient`),
 * filtering as the user types. A clear button sits inside the field while there is
 * text; Escape clears too. The browser's own clear button is hidden, since each draws
 * its own and Firefox none. */
function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const text = useText()
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="search-box worklist__search">
      <Search aria-hidden="true" focusable="false" size={16} />
      <input
        ref={input}
        type="search"
        aria-label={text.patientList.search}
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
      {value && (
        <button
          type="button"
          className="worklist__clear"
          aria-label={text.railSearchClear}
          onClick={() => {
            onChange('')
            input.current?.focus()
          }}
        >
          <X aria-hidden="true" focusable="false" size={14} />
        </button>
      )}
    </div>
  )
}

// --- Start here ----------------------------------------------------------------------------

/** The patient to open first, as one slim strip: an overline, their initials, name and
 * MRN, the work they have that this role can act on as pills (`first.kinds`, the lead
 * kind first), and a link to the tab where that work is done. The tab comes from
 * `workCounts`, the one place that maps work to a tab. */
function StartHereStrip({ first }: { first: StartHere }) {
  const text = useText()
  const words = text.patientList.startHere
  const headingId = useId()
  const counts = workCounts(first.patient, text)
  const tab = counts.find((item) => item.kind === first.kind)!.tab
  return (
    <section className="start-here" aria-labelledby={headingId}>
      <h2 id={headingId} className="start-here__title overline">{words.title}</h2>
      <span className="start-here__avatar" aria-hidden="true">{initials(first.patient.full_name)}</span>
      <p className="start-here__patient">
        <span className="start-here__name">{first.patient.full_name}</span>{' '}
        <span className="mono start-here__mrn">{first.patient.mrn}</span>
      </p>
      <div className="need-list start-here__work">
        {first.kinds.map((kind) => (
          <WorkPill key={kind} item={counts.find((item) => item.kind === kind)!} />
        ))}
      </div>
      <Link to={`/patients/${first.patient.id}/${tab}`} className="button start-here__open">
        {words.open[first.kind]}
        <ArrowRight className="button__icon" aria-hidden="true" focusable="false" size={16} />
      </Link>
    </section>
  )
}

// --- Sorting -----------------------------------------------------------------------------

type SortKey = PatientColumn

/** The sortable columns in the order the table shows them. Their labels, and the words
 * the table's foot uses for each, are in `text.patientList.columns`. */
const COLUMNS: SortKey[] = ['name', 'needs', 'summary']

/** The order the backend lists patients in, so a new one lands where a reload puts it. */
function byName(a: Patient, b: Patient): number {
  return a.full_name.localeCompare(b.full_name) || a.id - b.id
}

/** Summaries that ask for a look first: a failed attempt, then out of date, then none,
 * then one being written, then up to date. */
const SUMMARY_RANK: Record<SummaryState, number> = {
  failed: 0, out_of_date: 1, none: 2, generating: 3, ready: 4,
}

/** All the work waiting on a patient: facts to review, open conflicts, failed documents
 * and the patient's open concerns, the four kinds the Needs attention cell shows. */
function waiting(patient: Patient): number {
  return patient.waiting_count + patient.open_conflict_count + patient.failed_document_count + patient.open_concern_count
}

/** How each column orders two patients ascending; ties fall back to the name, so the
 * order never depends on the order the server sent. Needs attention orders by the total
 * waiting, then by open conflicts, which can mean harm now. A module constant, so the
 * sort is not redone on every render (`useSortedRows`). */
const COMPARE: Record<SortKey, (a: Patient, b: Patient) => number> = {
  name: byName,
  needs: (a, b) => waiting(a) - waiting(b) || a.open_conflict_count - b.open_conflict_count || byName(a, b),
  summary: (a, b) => SUMMARY_RANK[a.summary_status] - SUMMARY_RANK[b.summary_status] || byName(a, b),
}

const BY_NAME: SortState<SortKey> = { key: 'name', direction: 'ascending' }

/** One empty list, so the sort hook sees the same array while nothing has loaded. */
const NO_PATIENTS: Patient[] = []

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
  // A ref, not state: it must block a second submit before React renders again, and
  // the button stays enabled so it can take focus back after a refusal.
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
      onCancel()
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
        <h2 id={titleId}>{words.create}</h2>
        <form aria-label={words.create} onSubmit={submit} noValidate>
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
                <select {...control} value={draft.sex}
                  onChange={(event) => set('sex')(event.target.value as Sex | '')}>
                  <option value="">{text.notKnown}</option>
                  {(Object.keys(text.sex) as Sex[]).map((sex) => (
                    <option key={sex} value={sex}>
                      {text.sex[sex]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="dialog__actions">
            <Button onClick={onCancel}>{text.cancel}</Button>
            <Button ref={submitButton} type="submit" variant="primary">
              {words.create}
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
