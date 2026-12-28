import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { Outlet, useLocation, useParams } from 'react-router'
import { ApiError, api, errorMessage, type Patient, type ReviewFact } from '../api/client'
import { CalendarClock, FileText, GitCompareArrows, ListChecks, NotebookText, UserRound, type LucideIcon } from 'lucide-react'
import {
  CountPill, PatientHeader, StateMessage, summaryLabel, TabNav, workCounts, type AllergyState, type Tab,
} from '../components'
import { useText } from '../preferences/context'
import { POLL_MS } from './DocumentsPage'
import NotFoundPage from './NotFoundPage'
import type { WorkspaceContext } from './workspace'
import './PatientWorkspace.css'

/** The frame of mock-up 3 and the screens beside it: the `PatientHeader`, the tabs, and
 * the current tab under them. Each tab is its own route under `/patients/:patientId`,
 * so the back button and bookmarks work.
 *
 * The tabs carry what waits on the patient as solid count pills (facts to review, open
 * conflicts, Failed documents), and the Summary tab its status when it asks for a look
 * or is being written, so a failure is seen wherever the nurse is; the header does not
 * repeat them (decision `ymarwaha/034`). The patient loads again on each tab change,
 * and every `POLL_MS` while a document is Queued or Reading, as the Documents tab's list
 * does (decisions `ymarwaha/023`, `ymarwaha/026`).
 *
 * The banner (heading, allergies, tabs) stays stuck under the top bar while the tab
 * scrolls, as an EHR's patient banner does, and the tab's sticky table headers sit
 * under it: `--sticky-top` carries the banner's measured height (record
 * `sbhargava24/023`).
 *
 * Each new tab screen adds one entry to `TABS` and one child route in `routes.tsx`. */
const TABS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: 'conflicts', label: 'Review', icon: GitCompareArrows },
  { path: 'documents', label: 'Documents', icon: FileText },
  { path: 'facts', label: 'Facts', icon: ListChecks },
  { path: 'timeline', label: 'Timeline', icon: CalendarClock },
  { path: 'summary', label: 'Summary', icon: NotebookText },
  // What the patient's portal will show, which a clinician approves (decision raggarwal24/015).
  { path: 'patient-overview', label: 'Patient overview', icon: UserRound },
]

/** Summary states that the Summary tab shows: those that ask for a look or say it is
 * being written. Up to date and None yet stay quiet, as a zero count does. */
const SUMMARY_ON_TAB = new Set(['out_of_date', 'failed', 'generating'])

export default function PatientWorkspace() {
  const patientId = Number(useParams().patientId)
  if (!Number.isInteger(patientId) || patientId <= 0) return <NotFoundPage />
  // Keyed by the id, so moving to another patient starts from an empty heading.
  return <Workspace key={patientId} patientId={patientId} />
}

/** What loading the heading's patient came to. */
type Loaded =
  | { state: 'loading' }
  | { state: 'ready'; patient: Patient }
  | { state: 'not-found' }
  | { state: 'failed'; message: string }

function Workspace({ patientId }: { patientId: number }) {
  const text = useText()
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const { pathname } = useLocation()
  // Bumped to load the patient again, by the timer below or by a tab.
  const [reloads, setReloads] = useState(0)
  const reloadPatient = useCallback(() => setReloads((count) => count + 1), [])

  useEffect(() => {
    let live = true
    api.patient(patientId).then(
      (patient) => live && setLoaded({ state: 'ready', patient }),
      (caught: unknown) => {
        if (!live) return
        // The backend answers 404 alike for a patient that does not exist and one
        // the user is not assigned to, and so does this screen.
        if (caught instanceof ApiError && caught.status === 404) setLoaded({ state: 'not-found' })
        // A failed reload keeps the heading it has; only a first load shows the error.
        else setLoaded((old) => (old.state === 'ready' ? old : { state: 'failed', message: errorMessage(caught) }))
      },
    )
    return () => {
      live = false
    }
  }, [patientId, pathname, reloads])

  const reading = loaded.state === 'ready' && loaded.patient.reading_document_count > 0
  useEffect(() => {
    if (!reading) return
    const timer = window.setInterval(reloadPatient, POLL_MS)
    return () => window.clearInterval(timer)
  }, [reading, reloadPatient])

  const allergies = useChartFacts(patientId, loaded.state === 'ready' ? loaded.patient : null, reloads)
  const banner = useRef<HTMLDivElement>(null)
  const stickyTop = useHeight(banner)

  if (loaded.state === 'not-found') return <NotFoundPage />

  const patient = loaded.state === 'ready' ? loaded.patient : null
  const name = patient?.full_name ?? 'Patient'
  // The browser title names the open tab too, since every tab shares the heading:
  // after switching tabs, a screen reader then says where the user is (WCAG 2.4.2).
  const open = TABS.find((tab) => pathname.endsWith(`/${tab.path}`))
  const counts = patient ? workCounts(patient, text) : []
  const summary = patient && SUMMARY_ON_TAB.has(patient.summary_status) ? summaryLabel(patient.summary_status, text) : null
  const tabs: Tab[] = TABS.map((tab) => {
    // A tab can hold more than one kind of work: Documents has failed documents and the
    // patient's concerns, each its own badge.
    const here = counts.filter((item) => item.tab === tab.path && item.count > 0)
    return {
      to: `/patients/${patientId}/${tab.path}`,
      label: tab.label,
      icon: tab.icon,
      badge: here.length > 0 ? (
        <>
          {here.map((count, index) => (
            <Fragment key={count.kind}>
              {/* A space between two pills, so they read as two counts, not "1 failed2 open". */}
              {index > 0 && ' '}
              {/* Conflicts also count "open", so a concern's pill names what it counts. */}
              <CountPill count={count.count} tone={count.tone!}
                unit={count.kind === 'concerns' ? `${count.unit} (${count.term})` : count.unit} />
            </Fragment>
          ))}
        </>
      ) : tab.path === 'summary' && summary ? (
        <CountPill count={summary.words} tone={summary.tone} />
      ) : undefined,
    }
  })
  return (
    <div
      className="patient-workspace"
      style={stickyTop ? ({ '--sticky-top': `calc(var(--topbar-height) + ${stickyTop}px)` } as CSSProperties) : undefined}
    >
      <div className="patient-workspace__banner" ref={banner}>
        <PatientHeader
          patientId={patientId}
          patient={patient}
          allergies={allergies.state}
          onRetryAllergies={allergies.retry}
          openTab={open?.path}
          documentTitle={open ? `${open.label} – ${name}` : name}
        />
        <TabNav label="Patient record" tabs={tabs} />
      </div>
      {/* Only the heading failed: the tabs load their own data and may still work. */}
      {loaded.state === 'failed' && (
        <StateMessage variant="error" onRetry={reloadPatient}>
          {loaded.message}
        </StateMessage>
      )}
      <Outlet context={{ patientId, patient, facts: allergies.facts, reloadPatient } satisfies WorkspaceContext} />
    </div>
  )
}

/** Decisions can change a previously approved fact without changing any counts.
 * A snapshot belongs only to the revision that requested it. Never reuse evidence
 * while a newer request is pending or after it fails. */
function useChartFacts(patientId: number, patient: Patient | null, revision: number) {
  const [snapshot, setSnapshot] = useState<{ key: string; facts: ReviewFact[] | null }>()
  const [tries, setTries] = useState(0)
  const retry = useCallback(() => setTries(count => count + 1), [])
  const key = patient ? `${patientId}:${patient.waiting_count}:${patient.reading_document_count}:${revision}:${tries}` : null
  useEffect(() => {
    if (key === null) return
    let live = true
    api.facts(patientId).then(
      facts => live && setSnapshot({ key, facts }),
      () => live && setSnapshot({ key, facts: null }),
    )
    return () => { live = false }
  }, [patientId, key])
  const facts = snapshot?.key === key ? snapshot.facts : undefined
  const state: AllergyState = facts === undefined ? { state: 'loading' }
    : facts === null ? { state: 'unavailable' }
    : { state: 'ready', allergies: facts.filter(f => f.current.kind === 'allergy' && f.status !== 'rejected') }
  return { state, retry, facts: facts ?? [] }
}

/** The element's height in pixels while it is sticky, kept current as it wraps or its
 * content changes. Zero when it is not sticky (a phone, PatientWorkspace.css) or where
 * ResizeObserver is missing (jsdom), which leaves `--sticky-top` unset. */
function useHeight(ref: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() =>
      setHeight(getComputedStyle(element).position === 'sticky' ? Math.round(element.getBoundingClientRect().height) : 0),
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return height
}
