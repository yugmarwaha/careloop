import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import {
  ArrowRight, ChevronRight, FileWarning, GitCompareArrows, ListChecks, LoaderCircle, MessageCircleWarning, Search, UserPlus,
  Users, X, type LucideIcon,
} from 'lucide-react'
import { ApiError, api, errorMessage, type Patient, type Sex, type SummaryState } from '../api/client'
import { useAuth } from '../auth/context'
import {
  Button, Card, CountPill, Field, Notice, PageHeading, SortHeader, StateMessage, StatusLabel, Tip,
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

/** Mock-up 1, at `/patients`: the patients the signed-in nurse or clinician is assigned
 * to, each with what waits for them and opening into its workspace, and **Create
 * patient**. The layout is `ymarwaha/036`'s, which replaces the tiles, the dark card and
 * the six-column table of `sbhargava24/035`; its rules (lanes, Start here, polling,
 * sorting, create) are unchanged.
 *
 * From the top: the heading with one line (how many patients) and **Create patient**;
 * **Start here**, a light card naming the one patient to open first for this user's role,
 * why, and a button to the tab where that work is done; one row of filter chips (All,
 * Facts, Conflicts, Failed, Reading, each with its count) beside a search over name and
 * MRN; then the table. A chip filters the table to the patients who have that work, and
 * pressing it again shows everyone. The rules are in `./worklist.ts`, worked out from the
 * counts the list already has, with no new request.
 *
 * A row has three columns: the patient (name, then age, sex and MRN, muted), what needs
 * attention (a pill for each kind of work that is above zero, nothing for a zero, so
 * only real work draws the eye), and the summary's status. The name is the row's link
 * and its one tab stop; a click anywhere on the row follows it. A Failed pill is its own
 * link to the patient's Documents tab, where Retry is (decision `ymarwaha/023`). Under
 * 640 px each row is a stacked card, and the pills say their words instead of a bare
 * number.
 *
 * The table is sorted by name until the user picks another column (Patient, Needs
 * attention or Summary), so a new patient lands where a reload puts it. Creating keeps
 * the user here, with focus on the new patient's link and the result announced, rather
 * than opening the workspace (decision `dgupta57/024`); it also clears the filter and the
 * search, so that link is in the table.
 *
 * The long sentence that used to sit under the heading ("4 facts to review and 2
 * possible conflicts are open. 1 document could not be read.") is now visually hidden:
 * the chips show the same totals, and a screen reader still hears every open count in
 * one place, including failed and unread documents, so nothing waiting is never claimed
 * while a document is unread (decision `sbhargava24/028`). It is not a live region, so
 * polling does not read it again.
 *
 * Every word is in `text.patientList` and the shared `text.work`, `text.summary`,
 * `text.age` and `text.sex`, in English or Spanish; names and MRNs are shown as written
 * (decision `sbhargava24/032`). */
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
  // All, so a filter never hides every row behind a chip that now says 0.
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
  // The page's one primary action: here at the top right, or inside the empty message.
  const createPatient = (
    <Button ref={createButton} variant="primary" icon={UserPlus} onClick={() => setCreating(true)}>
      {words.create}
    </Button>
  )
  // The page's one status region says a result or, failing that, that nothing matches.
  const status = announcement || (listed && shown.length === 0 ? words.noMatch : '')

  return (
    <div className="patient-list-page">
      <div className="patient-list__top">
        <PageHeading title={words.heading} subtitle={listed ? words.assignedCount(patients.length) : words.assigned} />
        {!creating && !empty && createPatient}
      </div>
      {/* The page's one status region: tests and screen readers rely on there being one. */}
      <p className="visually-hidden" role="status">
        {status}
      </p>
      {listed && <p className="visually-hidden">{`${words.assigned} ${words.openWork(openWork(lanes))}`}</p>}
      {creating && (
        <CreatePatientForm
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
      {patients === null && !error && <StateMessage variant="loading" label={words.loading} rows={4} />}
      {empty && (
        <Card>
          <StateMessage variant="empty" title={words.emptyTitle} action={!creating && createPatient}>
            {words.emptyText}
          </StateMessage>
        </Card>
      )}
      {first && <StartHereCard first={first} />}
      {listed && (
        <div className="patient-list__tools">
          <LaneChips totals={lanes} lane={lane} onChoose={(next) => setChosenLane(next === lane ? 'all' : next)} />
          <SearchBox value={query} onChange={setQuery} />
        </div>
      )}
      {listed && (
        <div className="patient-list__panel">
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
                    </th>
                    <td className="patient-list__needs">
                      <NeedsCell patient={patient} />
                    </td>
                    <td className="patient-list__summary">
                      <StatusLabel tone={summary.tone}>{summary.words}</StatusLabel>
                    </td>
                    <td className="patient-list__go" aria-hidden="true">
                      <ChevronRight size={20} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {shown.length === 0 && <p className="patient-list__none">{words.noMatch}</p>}
          <p className="patient-list__foot">
            {lane !== 'all' && `${words.onlyWith[lane]} `}
            {searching && `${words.matching(query.trim())} `}
            {words.sortedBy(shown.length, words.columns[sort.key].by, words.columns[sort.key][sort.direction])}
          </p>
        </div>
      )}
    </div>
  )
}

// --- Icons and tones -----------------------------------------------------------------------

/** One icon per kind of work, the same on the chips, the pills and the workspace's tabs
 * (checklist for facts, compare arrows for conflicts, file-warning for a failed file),
 * so a kind is known by its shape as well as its colour (proposal section 2, "Icons").
 * A patient's concern has a pill and no chip; its icon is the one the Facts tab's
 * "Patient concern" label uses. */
const LANE_ICON: Record<Lane | WorkKind, LucideIcon> = {
  all: Users, facts: ListChecks, conflicts: GitCompareArrows, failed: FileWarning, reading: LoaderCircle,
  concerns: MessageCircleWarning,
}

/** A chip's count takes its work's tone from `workCounts` (ai for facts, caution for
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
 * `ymarwaha/023`). On the Start here card (no `patient`) it always shows its words and
 * is not a link. The count and the words that stand in for it are `aria-hidden`, and a
 * visually hidden span holds the one name screen readers hear, so nothing is read twice. */
function WorkPill({ item, patient }: { item: WorkCount; patient?: Patient }) {
  const words = useText().patientList
  const phrase = words.need[item.kind](item.count)
  // The patient a Failed pill links to; null for every other pill and on the card.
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

// --- Filter chips and search -----------------------------------------------------------------

/** The filter chips: one toggle button per lane with its icon, short name and count,
 * the full name in a tip. `aria-pressed` says which filter is on; a lane no patient is
 * in is disabled and muted, since it would empty the table. The name a screen reader
 * hears adds how many patients carry the work ("Conflicts 4 in 3 patients"). */
function LaneChips({ totals, lane, onChoose }: { totals: LaneTotal[]; lane: Lane; onChoose: (lane: Lane) => void }) {
  const words = useText().patientList.lanes
  return (
    <div className="lane-chips" role="group" aria-label={words.label}>
      {totals.map((total) => {
        const Icon = LANE_ICON[total.lane]
        const none = total.lane !== 'all' && total.patients === 0
        return (
          <button
            key={total.lane}
            type="button"
            className="lane-chip has-tip"
            aria-pressed={lane === total.lane}
            disabled={none}
            onClick={() => onChoose(total.lane)}
          >
            <Icon className="lane-chip__icon" aria-hidden="true" focusable="false" size={16} />
            {/* The spaces keep the button's name readable: a name from content does not
                add them between spans. */}
            <span>{words.short[total.lane]}</span>{' '}
            <CountPill count={total.count} tone={none ? 'neutral' : LANE_TONE[total.lane]} />
            {total.lane !== 'all' && <span className="visually-hidden"> {words.across(total.patients)}</span>}
            <Tip placement="start">{words.names[total.lane]}</Tip>
          </button>
        )
      })}
    </div>
  )
}

/** A search over the list by name or MRN, ignoring case and accents (`matchesPatient`),
 * filtering as the user types. A round clear button sits inside the field while there is
 * text; Escape clears too. The browser's own clear button is hidden, since each draws
 * its own and Firefox none. */
function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const text = useText()
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="patient-search">
      <Search className="patient-search__icon" aria-hidden="true" focusable="false" size={16} />
      <input
        ref={input}
        type="search"
        className="patient-search__input"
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
          className="patient-search__clear"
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

/** The patient to open first: their initials, name and MRN, the work they have that this
 * role can act on as pills (`first.kinds`, the lead kind first), and a button to the tab
 * where that work is done. The tab comes from `workCounts`, the one place that maps work
 * to a tab. A light card, like the workspace's header (decision `ymarwaha/034`). */
function StartHereCard({ first }: { first: StartHere }) {
  const text = useText()
  const words = text.patientList.startHere
  const headingId = useId()
  const counts = workCounts(first.patient, text)
  const tab = counts.find((item) => item.kind === first.kind)!.tab
  return (
    <section className="start-here" aria-labelledby={headingId}>
      <span className="start-here__avatar" aria-hidden="true">{initials(first.patient.full_name)}</span>
      <div className="start-here__body">
        <h2 id={headingId} className="start-here__title">{words.title}</h2>
        <p className="start-here__patient">
          <span className="start-here__name">{first.patient.full_name}</span>{' '}
          <span className="mono start-here__mrn">{first.patient.mrn}</span>
        </p>
        <div className="need-list">
          {first.kinds.map((kind) => (
            <WorkPill key={kind} item={counts.find((item) => item.kind === kind)!} />
          ))}
        </div>
      </div>
      <Link to={`/patients/${first.patient.id}/${tab}`} className="button button--primary start-here__open">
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
 * (`text.patientList.openWork`): the same totals the chips show. */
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

/** The form, in a panel between the heading and the table (not a dialog, so the list
 * stays in view), its four fields on one row where they fit. A taken MRN (409) or a blank required value is shown on
 * its field, with focus there; any other refusal is shown above the buttons, with focus
 * on **Create patient**, as decision `raggarwal24/010` asks. */
function CreatePatientForm({
  onCreated,
  onCancel,
}: {
  onCreated: (patient: Patient) => void
  onCancel: () => void
}) {
  const text = useText()
  const words = text.patientList
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [mrnError, setMrnError] = useState<string | null>(null)
  const [nameError, setNameError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A ref, not state: it must block a second submit before React renders again, and
  // the button stays enabled so it can take focus back after a refusal.
  const sending = useRef(false)
  const mrnInput = useRef<HTMLInputElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  const set = <K extends keyof Draft>(field: K) => (value: Draft[K]) =>
    setDraft((current) => ({ ...current, [field]: value }))

  // The form opens where the user will type first.
  useEffect(() => mrnInput.current?.focus(), [])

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

  return (
    <Card title={words.create}>
      <form aria-label={words.create} onSubmit={submit} noValidate>
        <div className="patient-form__fields">
          <Field label={words.form.mrn} error={mrnError ?? undefined} required>
            {(control) => (
              <input {...control} ref={mrnInput} value={draft.mrn} maxLength={32}
                autoComplete="off" onChange={(event) => set('mrn')(event.target.value)} />
            )}
          </Field>
          <Field label={words.form.fullName} error={nameError ?? undefined} required>
            {(control) => (
              <input {...control} ref={nameInput} value={draft.fullName} maxLength={200}
                autoComplete="off" onChange={(event) => set('fullName')(event.target.value)} />
            )}
          </Field>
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
        <div className="button-row">
          <Button ref={submitButton} type="submit" variant="primary">
            {words.create}
          </Button>
          <Button onClick={onCancel}>{text.cancel}</Button>
        </div>
      </form>
    </Card>
  )
}

// --- helpers -------------------------------------------------------------------------

/** Today as `YYYY-MM-DD` in the user's time zone: the latest date of birth allowed. */
function today(): string {
  return new Date().toLocaleDateString('en-CA')
}
