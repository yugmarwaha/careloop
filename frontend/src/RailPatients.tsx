import { Search, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react'
import { NavLink, useLocation } from 'react-router'
import { api, type Patient } from './api/client'
import { Tip, workCounts } from './components'
import { matchesPatient } from './pages/worklist'
import { useText } from './preferences/context'

/** The signed-in user's assigned patients, by name, each a link to their workspace, for
 * the wide rail under **Patients** (decision ymarwaha/033). The shell mounts it only
 * while the list shows, so a folded list or a narrow rail asks the backend nothing.
 *
 * It loads `GET /api/patients` (the patient list's own call) when it mounts and again on
 * each navigation, so a review on one screen shows in the names' counts on the next. It
 * does not poll: the patient list screen already does while documents are read, and a
 * second loop in the shell would double that traffic for a glance-only list. While the
 * first load runs, and if a load fails, it shows nothing: the Patients link above it
 * still works, and a failed later load keeps the names it had.
 *
 * The open patient's link takes `aria-current="page"` (NavLink matches every tab under
 * it). Each row shows the first name alone, or the first name and the last initial
 * ("Jay C.") where two assigned patients share a first name (`railNames`), so the
 * narrow rail stays readable; the full name shows in a Tip on hover and keyboard focus,
 * and stays the link's accessible name. When
 * work waits on a patient (facts to review, open conflicts, Failed documents, as in
 * `workCounts`), a quiet count follows the name and the link's name says it in words;
 * never a colour, since a count is never patient risk. No `<ul>`/`<li>`: screens' tests
 * count every list item on the page.
 *
 * A search field over the names filters them as the user types, by name or MRN,
 * ignoring case and accents ("jose" finds "José"), and says "No match" when none is left
 * (decision ymarwaha/035), by the patient list's own rule (`matchesPatient`). Escape
 * clears it; the down arrow moves into the names. The filter is the browser's own: the
 * list is already loaded, and short. */
export function RailPatients() {
  const text = useText()
  const { pathname } = useLocation()
  const [patients, setPatients] = useState<Patient[] | null>(null)
  const [query, setQuery] = useState('')
  const fieldId = useId()
  const field = useRef<HTMLInputElement>(null)
  const names = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    api.assignedPatients().then(
      (list) => live && setPatients(list),
      () => undefined, // nothing on a first failure; a later one keeps the names it had
    )
    return () => {
      live = false
    }
  }, [pathname])

  if (!patients) return null
  const short = railNames(patients)
  const sorted = [...patients]
    .sort((a, b) => a.full_name.localeCompare(b.full_name))
    .filter((patient) => matchesPatient(patient, query))

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && query) {
      event.preventDefault()
      setQuery('')
    } else if (event.key === 'ArrowDown') {
      const first = names.current?.querySelector('a')
      if (first) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  return (
    <>
      <div className="app-rail__search">
        <label htmlFor={fieldId} className="visually-hidden">
          {text.railSearch}
        </label>
        <Search className="app-rail__search-icon" aria-hidden="true" size={16} />
        <input
          ref={field}
          id={fieldId}
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder={text.railSearch}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {query && (
          <button
            type="button"
            className="app-rail__search-clear has-tip"
            onClick={() => {
              setQuery('')
              field.current?.focus()
            }}
          >
            <X aria-hidden="true" size={14} />
            <span className="visually-hidden">{text.railSearchClear}</span>
            <Tip>{text.railSearchClear}</Tip>
          </button>
        )}
      </div>
      {/* On the page from the start, so "No match" is announced when it appears. */}
      <p className="app-rail__empty" role="status">
        {sorted.length === 0 ? text.railNoMatch : ''}
      </p>
      <div ref={names} className="app-rail__names">
        {sorted.map((patient) => {
          const waiting = workCounts(patient, text).reduce((sum, work) => sum + work.count, 0)
          return (
            <NavLink
              key={patient.id}
              to={`/patients/${patient.id}`}
              className="app-rail__patient has-tip"
              // The full name, whatever the row shows. It also pins the name: engines
              // join a hidden span to the visible one differently.
              aria-label={waiting > 0 ? `${patient.full_name}, ${text.railOpenWork(waiting)}` : patient.full_name}
              onPointerEnter={placeTip}
              onFocus={placeTip}
            >
              <span className="app-rail__patient-name">{short.get(patient.id)}</span>
              <Tip placement="side">{patient.full_name}</Tip>
              {waiting > 0 && (
                <span className="app-rail__count" aria-hidden="true">
                  {waiting}
                </span>
              )}
            </NavLink>
          )
        })}
      </div>
    </>
  )
}

/** What each row shows: the first name, or where two patients share one (ignoring case
 * and accents), the first name and the last name's initial, as "Jay C.". */
function railNames(patients: readonly Patient[]): Map<number, string> {
  const words = (patient: Patient) => patient.full_name.trim().split(/\s+/)
  const same = new Intl.Collator(undefined, { sensitivity: 'base' }).compare
  const firsts = patients.map((patient) => words(patient)[0])
  return new Map(
    patients.map((patient) => {
      const parts = words(patient)
      const shared = parts.length > 1 && firsts.filter((first) => same(first, parts[0]) === 0).length > 1
      return [patient.id, shared ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0]]
    }),
  )
}

/** Puts the row's Tip beside the row. The names scroll, and a scrolling box clips what
 * sticks out of it, so the tip is fixed to the window (index.css) and told here where
 * the row is, each time the pointer or focus arrives. */
function placeTip(event: SyntheticEvent<HTMLElement>) {
  const row = event.currentTarget.getBoundingClientRect()
  event.currentTarget.style.setProperty('--tip-x', `${row.right}px`)
  event.currentTarget.style.setProperty('--tip-y', `${row.top + row.height / 2}px`)
}
