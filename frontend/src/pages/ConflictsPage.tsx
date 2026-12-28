import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Lock } from 'lucide-react'
import { api, errorMessage, type Conflict, type ConflictStatus, type ConflictsView, type PatientDocument } from '../api/client'
import { useAuth } from '../auth/context'
import {
  ConflictComparison,
  conflictSubject,
  CountPill,
  Notice,
  orderConflicts,
  StateMessage,
} from '../components'
import { usePatientId, useReloadPatient } from './workspace'
import './ConflictsPage.css'

type Filter = ConflictStatus

const FILTERS: { status: Filter; label: string }[] = [
  { status: 'open', label: 'Open' },
  { status: 'resolved', label: 'Resolved' },
  { status: 'dismissed', label: 'Dismissed' },
]

/** The Possible conflicts tab (proposal section 5), a review queue: a toolbar with the
 * Open / Resolved / Dismissed filter and their counts, a one-line warning when drug names
 * wait for a generic name, then one `ConflictComparison` row per conflict of the chosen
 * status, open high risk first. A conflict decided or reopened here stays in the list it
 * was in until the filter changes, so the reader sees what they did. A clinician resolves
 * or dismisses one with a note, or reopens a decided one with a note; nurses read only.
 * The page owns loading, the order, where focus goes after an action and what is
 * announced (decisions `dgupta57/025`, `ymarwaha/021`, `ymarwaha/025`). */
export default function ConflictsPage() {
  const patientId = usePatientId()
  // Loads the heading again after each change here, so its counts, the tab badges and
  // the allergy band follow the decision without a tab change.
  const reloadPatient = useReloadPatient()
  const { session } = useAuth()
  const canDecide = session.status === 'signed-in' && session.user.role === 'clinician'

  const [params, setParams] = useSearchParams()
  // A malformed or duplicate document parameter must never reveal the whole queue.
  const raw = params.getAll('document').join(',')
  const linkedDocument = !params.has('document') ? null
    : /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : NaN
  const [documents, setDocuments] = useState<ReadonlyMap<number, PatientDocument>>(new Map())
  const [view, setView] = useState<ConflictsView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('open')
  // Conflicts acted on since the filter was chosen: they stay listed under it.
  const [kept, setKept] = useState<ReadonlySet<number>>(new Set())
  // Why a decision was refused because someone else decided first, by conflict id. Kept
  // here, not in the card's form, because the reload takes the form away.
  const [refusals, setRefusals] = useState<Record<number, string>>({})
  const [announcement, setAnnouncement] = useState('')
  // The conflict whose heading takes focus after a decision, with a counter so the same
  // one can be asked again. Without it, focus falls to the page when the form goes.
  const [focusOn, setFocusOn] = useState<{ id: number; request: number } | null>(null)
  const headings = useRef(new Map<number, HTMLHeadingElement>())
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    // Missing metadata must never block clinical review. Undated rows say so.
    api.documents(patientId).then(
      (files) => live && setDocuments(new Map(files.map((file) => [file.id, file]))),
      () => live && setDocuments(new Map()),
    )
    api.conflicts(patientId).then(
      (loaded) => live && setView(loaded),
      (caught: unknown) => live && setError(errorMessage(caught)),
    )
    return () => {
      live = false
    }
  }, [patientId, attempt])

  useEffect(() => {
    if (focusOn !== null) headings.current.get(focusOn.id)?.focus()
  }, [focusOn])

  const retry = useCallback(() => {
    setError(null)
    setView(null)
    setAttempt((n) => n + 1)
  }, [])

  if (error) return <StateMessage variant="error" onRetry={retry}>{error}</StateMessage>
  if (view === null) return <StateMessage variant="loading" label="Loading the conflicts" rows={3} />

  const conflicts = linkedDocument !== null
    ? view.conflicts.filter((item) => item.facts.some((fact) => fact.document_id === linkedDocument))
    : view.conflicts
  const ordered = orderConflicts(conflicts)
  const shown = ordered.filter((conflict) => conflict.status === filter || kept.has(conflict.id))
  const focus = (id: number) => setFocusOn((old) => ({ id, request: (old?.request ?? 0) + 1 }))
  const keep = (id: number) => setKept((current) => new Set(current).add(id))

  function choose(next: Filter) {
    setFilter(next)
    setKept(new Set())
  }

  function replace(changed: Conflict, words: string) {
    const next = view!.conflicts.map((conflict) => (conflict.id === changed.id ? changed : conflict))
    setView({ ...view!, conflicts: next })
    keep(changed.id)
    setAnnouncement(`${words}: ${conflictSubject(changed)}.`)
    reloadPatient()
  }

  function decided(changed: Conflict, words: string) {
    replace(changed, words)
    // On to the next open conflict below where this one was, else the first still open,
    // else this one. The others' statuses did not change, so the old order says.
    const position = ordered.findIndex((conflict) => conflict.id === changed.id)
    const stillOpen = (conflict: Conflict) => conflict.status === 'open' && conflict.id !== changed.id
    const target = ordered.slice(position + 1).find(stillOpen) ?? ordered.find(stillOpen) ?? changed
    if (target.status === filter || target.id === changed.id) focus(target.id)
    else focus(changed.id)
  }

  // A reopened conflict keeps its place in this list with its form back, so focus
  // follows it to its heading; the note field is one Tab away.
  function reopened(changed: Conflict) {
    replace(changed, 'Reopened')
    focus(changed.id)
  }

  async function decidedElsewhere(id: number, message: string) {
    setRefusals((current) => ({ ...current, [id]: message }))
    keep(id)
    try {
      setView(await api.conflicts(patientId))
      reloadPatient()
    } catch (caught: unknown) {
      setError(errorMessage(caught))
      return
    }
    focus(id)
  }

  const counts: Record<Filter, number> = { open: 0, resolved: 0, dismissed: 0 }
  for (const conflict of conflicts) counts[conflict.status] += 1
  const waiting = view.unnormalized_count
  const current = FILTERS.find((option) => option.status === filter)!

  return (
    <div className="conflicts">
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {linkedDocument !== null && (
        <div className="conflicts__toolbar">
          <strong>{documents.get(linkedDocument)?.filename ?? 'Linked document'}</strong>
          <button type="button" className="conflicts__clear" onClick={() => {
            const next = new URLSearchParams(params)
            next.delete('document')
            setParams(next)
          }}>Show all documents</button>
        </div>
      )}
      {/* Outside the list's branches: an empty list is when a missing conflict matters most. */}
      {waiting > 0 && (
        <Notice tone="warn">
          {waiting === 1 ? '1 drug name is' : `${waiting} drug names are`} not normalized yet, so a
          conflict between two names for one drug may be missing.
        </Notice>
      )}
      {conflicts.length === 0 ? (
        <div className="card">
          <StateMessage variant="empty" art="conflicts" title="No possible conflicts">
            The rules run again after each document is read and each fact is corrected.
          </StateMessage>
        </div>
      ) : (
        <>
          <div className="conflicts__toolbar">
            <div className="segmented" role="group" aria-label="Show conflicts">
              {FILTERS.map((option) => (
                <button
                  key={option.status}
                  type="button"
                  aria-pressed={filter === option.status}
                  onClick={() => choose(option.status)}
                >
                  {option.label}
                  <CountPill
                    count={counts[option.status]}
                    tone={option.status === 'open' && counts.open > 0 ? 'caution' : 'neutral'}
                  />
                </button>
              ))}
            </div>
            {!canDecide && (
              <p className="conflicts__read-only">
                <Lock aria-hidden="true" focusable="false" size={14} />
                Only a clinician can resolve, dismiss or reopen a conflict.
              </p>
            )}
          </div>
          {shown.length === 0 ? (
            <div className="card">
              <StateMessage variant="empty" art="done" title={`No ${current.label.toLowerCase()} conflicts`} />
            </div>
          ) : (
            <div className="conflicts__list">
              {shown.map((conflict, index) => (
                <ConflictComparison
                  key={conflict.id}
                  conflict={conflict}
                  documents={documents}
                  linkedDocument={linkedDocument}
                  initialDock={index === 0}
                  canDecide={canDecide}
                  refusal={refusals[conflict.id] ?? null}
                  headingRef={(heading) => {
                    if (heading) headings.current.set(conflict.id, heading)
                    else headings.current.delete(conflict.id)
                  }}
                  onDecided={decided}
                  onReopened={reopened}
                  onDecidedElsewhere={(message) => decidedElsewhere(conflict.id, message)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
