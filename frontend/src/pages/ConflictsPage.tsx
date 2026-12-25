import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorMessage, type Conflict, type ConflictsView } from '../api/client'
import { useAuth } from '../auth/context'
import {
  ConflictComparison,
  conflictSubject,
  Notice,
  orderConflicts,
  StateMessage,
} from '../components'
import { usePatientId, useReloadPatient } from './workspace'
import './ConflictsPage.css'

/** The Possible conflicts tab (proposal section 5): the counts, the normalization
 * warning, then a dense list with a sticky column header, one `ConflictComparison` row
 * per conflict, open high-risk ones first, then the other open ones (opened under their
 * line), then the decided ones closed to their line. A clinician resolves or dismisses
 * one with a note, or reopens a decided one with a note; nurses read only. The page owns loading, the
 * order, where focus goes after an action and what is announced (decisions
 * `dgupta57/025`, `ymarwaha/021`, `ymarwaha/025`). */
export default function ConflictsPage() {
  const patientId = usePatientId()
  // Loads the heading again after each change here, so its counts, the tab badges and
  // the allergy band follow the decision without a tab change.
  const reloadPatient = useReloadPatient()
  const { session } = useAuth()
  const canDecide = session.status === 'signed-in' && session.user.role === 'clinician'

  const [view, setView] = useState<ConflictsView | null>(null)
  const [error, setError] = useState<string | null>(null)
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

  const conflicts = view.conflicts
  const ordered = orderConflicts(conflicts)
  const focus = (id: number) => setFocusOn((old) => ({ id, request: (old?.request ?? 0) + 1 }))

  function replace(changed: Conflict, words: string) {
    const next = conflicts.map((conflict) => (conflict.id === changed.id ? changed : conflict))
    setView({ ...view!, conflicts: next })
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
    focus(target.id)
  }

  // A reopened conflict moves up among the open ones with its form back, so focus
  // follows it to its heading; the note field is one Tab away.
  function reopened(changed: Conflict) {
    replace(changed, 'Reopened')
    focus(changed.id)
  }

  async function decidedElsewhere(id: number, message: string) {
    setRefusals((current) => ({ ...current, [id]: message }))
    try {
      setView(await api.conflicts(patientId))
      reloadPatient()
    } catch (caught: unknown) {
      setError(errorMessage(caught))
      return
    }
    focus(id)
  }

  const counts = { open: 0, resolved: 0, dismissed: 0 }
  for (const conflict of conflicts) counts[conflict.status] += 1
  const waiting = view.unnormalized_count

  return (
    <div className="conflicts">
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      <div className="conflicts__intro">
        <p className="muted">CareLoop shows where documents disagree. It does not decide which is correct.</p>
        <p className="small muted conflicts__counts">
          Open: {counts.open} · Resolved: {counts.resolved} · Dismissed: {counts.dismissed}. Every
          decision is saved with the clinician’s name and the time.
          {!canDecide && ' Only a clinician can resolve, dismiss or reopen a conflict.'}
        </p>
      </div>
      {waiting > 0 && (
        <Notice tone="warn">
          {waiting === 1 ? '1 drug name is' : `${waiting} drug names are`} not normalized yet, so a
          conflict between two names for one drug may be missing.
        </Notice>
      )}
      {conflicts.length === 0 ? (
        <StateMessage variant="empty" title="No possible conflicts">
          The rules run again after each document is read and each correction or rejection of a
          fact.
        </StateMessage>
      ) : (
        <div className="conflicts__table">
          {/* The column names, for sighted readers. Each row's cells also carry their own
              words (hidden on a wide screen), and a row is a region named by its subject,
              so a screen reader needs no header row; a real table cannot hold a region
              per conflict. */}
          <div className="conflict-columns conflicts__head" aria-hidden="true">
            <span>Severity</span>
            <span>Subject</span>
            <span>Sources</span>
            <span>Status</span>
            <span>Decided by</span>
            <span />
          </div>
          <div className="conflicts__list">
            {ordered.map((conflict) => (
              <ConflictComparison
                key={conflict.id}
                conflict={conflict}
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
        </div>
      )}
    </div>
  )
}
