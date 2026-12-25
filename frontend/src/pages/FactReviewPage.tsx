import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react'
import { ChevronDown, Info, Search, TriangleAlert } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import {
  api,
  documentPageUrl,
  errorMessage,
  NOTE_MAX,
  type Concern,
  type FactKind,
  type FactValues,
  type ReviewFact,
} from '../api/client'
import { useAuth } from '../auth/context'
import {
  Button,
  FactCard,
  Field,
  Notice,
  ReviewActionBar,
  reviewShortcut,
  SourceViewer,
  StateMessage,
  Tip,
  useShortcutSetting,
  type AuditEvent,
  type ReviewAction,
} from '../components'
import { factText, KIND_ORDER, kindName } from '../facts'
import EvidenceSearch from './EvidenceSearch'
import { usePatientId, useReloadPatient } from './workspace'
import './FactReviewPage.css'

/** A fact still waiting for a clinician. Unverified facts wait too: a check failed,
 * and the clinician decides with the reason in front of them. */
function waiting(fact: ReviewFact): boolean {
  return fact.status === 'pending' || fact.status === 'unverified'
}

/** A fact a clinician stands behind: approved, or corrected. */
function verified(fact: ReviewFact): boolean {
  return fact.status === 'approved' || fact.status === 'corrected'
}

/** Which facts the list shows (decision ymarwaha/034): those waiting, those verified,
 * or all. It opens on Waiting when anything waits, and the choice is kept for the
 * browser session in `sessionStorage`, so moving between patients keeps it. */
type Filter = 'waiting' | 'verified' | 'all'
/** `label` is what the chip shows; `more` is the rest of its name, hidden on screen so
 * the chips fit the header's row ("Waiting (3)" is read "Waiting for review (3)"). */
const FILTERS: { id: Filter; label: string; more?: string; matches: (fact: ReviewFact) => boolean }[] = [
  { id: 'waiting', label: 'Waiting', more: ' for review', matches: waiting },
  { id: 'verified', label: 'Verified', matches: verified },
  { id: 'all', label: 'All', matches: () => true },
]
const FILTER_KEY = 'careloop.factFilter'

function storedFilter(): Filter | null {
  try {
    const value = window.sessionStorage.getItem(FILTER_KEY)
    return FILTERS.some((filter) => filter.id === value) ? (value as Filter) : null
  } catch {
    return null
  }
}

function storeFilter(filter: Filter) {
  try {
    window.sessionStorage.setItem(FILTER_KEY, filter)
  } catch {
    // Storage is off: the choice lasts while the tab is open.
  }
}

type Mode = 'approve' | 'correct' | 'reject'
type Verb = 'Approved' | 'Corrected' | 'Rejected'

/** "Undo approving …": the words of the toast's Undo button for each decision. */
const UNDOING: Record<Verb, string> = { Approved: 'approving', Corrected: 'correcting', Rejected: 'rejecting' }

/** Mock-up 2, the Facts tab (proposal section 5 with section 10; record
 * `sbhargava24/023`, which supersedes the list-left cards of `ymarwaha/024`; decluttered
 * in `ymarwaha/034`). The selected fact's page is on the left in a sticky
 * `SourceViewer`, every quote on it underlined and the fact's own filled, with the
 * document picker in its toolbar. The facts are on the right, filtered to Waiting,
 * Verified or All (Waiting first when anything waits), in foldable groups by kind,
 * each a slim `FactCard` row (a status icon with a tip, then the value); the
 * selected one opens under its row with its quote, provenance and history, and for a
 * clinician the `ReviewActionBar` (Approve, Correct, Reject, Previous and Next, with the
 * keys A, C, R, J and K while focus is in the list) and the open form. The last
 * decision can be undone from the bar's toast (`POST /facts/{id}/reopen`). Approving an
 * Unverified fact opens a confirmation in its row, and only **Approve anyway** approves
 * (decision `ymarwaha/022`). The facts panel's header is one row (decision `ymarwaha/034`,
 * "Facts tab layout, second pass"): the title with an info icon holding the rule that
 * only verified or corrected facts reach the summary, the filter chips, and a search
 * button that opens evidence search inline at the top of the panel; closing it puts
 * focus back on the button. History comes from the patient's audit log, loaded once
 * per visit and again after each decision. Nurses read only. Only verified and
 * corrected facts reach the summary and the timeline. */
export default function FactReviewPage() {
  const patientId = usePatientId()
  // Loads the heading again after each change here, so its counts, the tab badges and
  // the allergy band follow the decision without a tab change.
  const reloadPatient = useReloadPatient()
  const { session } = useAuth()
  const canReview = session.status === 'signed-in' && session.user.role === 'clinician'

  const [facts, setFacts] = useState<ReviewFact[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [documentId, setDocumentId] = useState<number | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [searchParams] = useSearchParams()
  const askedFor = Number(searchParams.get('fact')) || null
  const [announcement, setAnnouncement] = useState('')
  // The card whose select button takes keyboard focus, with a counter so the same card
  // can be asked again. Without it, focus falls to the page when the pressed control goes.
  const [focusOn, setFocusOn] = useState<{ id: number; request: number } | null>(null)
  const [barFocus, setBarFocus] = useState<{ action: Mode; request: number } | null>(null)
  const [editing, setEditing] = useState<{ id: number; mode: Mode } | null>(null)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const [undo, setUndo] = useState<{ id: number; verb: Verb; name: string; busy: boolean; error: string | null } | null>(null)
  const [history, setHistory] = useState<Map<number, AuditEvent[]> | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [shortcuts, setShortcuts] = useShortcutSetting()
  const [filter, setFilter] = useState<Filter | null>(storedFilter)
  // Facts decided or undone since the filter was last chosen stay in the list, so a
  // decision never makes its row (and its Undo) vanish under Waiting.
  const [kept, setKept] = useState<ReadonlySet<number>>(new Set())
  // Kinds whose group the user folded.
  const [folded, setFolded] = useState<ReadonlySet<FactKind>>(new Set())
  // Evidence search, open inline at the top of the facts panel, and the button that opens
  // it, which takes focus back when the panel closes.
  const [searching, setSearching] = useState(false)
  const searchButton = useRef<HTMLButtonElement>(null)
  const closedSearch = useRef(false)

  useEffect(() => {
    let live = true
    api.facts(patientId).then(
      (loaded) => {
        if (!live) return
        setError(null)
        setFacts(loaded)
        setFilter((old) => old ?? (loaded.some(waiting) ? 'waiting' : 'all'))
        // Open on the fact the link asked for (`?fact=12`, from a patient's concern on
        // the Documents tab), else on the first fact that needs a decision, in the order
        // the list shows, so review starts where the work is. The asked-for fact stays
        // listed whatever the filter, as a fact decided since the filter was chosen does.
        const ordered = inReviewOrder(loaded)
        const asked = ordered.find((fact) => fact.id === askedFor)
        if (asked) setKept((old) => new Set(old).add(asked.id))
        const first = asked ?? ordered.find(waiting) ?? ordered[0]
        setDocumentId(first?.document_id ?? null)
        setSelectedId(first?.id ?? null)
      },
      (caught: unknown) => live && setError(errorMessage(caught)),
    )
    return () => {
      live = false
    }
  }, [patientId, attempt, askedFor])

  // The facts' history, from one request for the whole patient, split by fact.
  const loadHistory = useCallback(() => {
    api.patientAudit(patientId).then(
      (events) => {
        const byFact = new Map<number, AuditEvent[]>()
        for (const event of events) {
          if (event.target_type !== 'fact') continue
          byFact.set(event.target_id, [...(byFact.get(event.target_id) ?? []), event])
        }
        setHistory(byFact)
        setHistoryError(null)
      },
      (caught: unknown) => setHistoryError(errorMessage(caught)),
    )
  }, [patientId])
  useEffect(loadHistory, [loadHistory])

  // The patient's open concerns from their portal, by fact, for each card's "Patient
  // concern". Answering one is on the Documents tab, so this loads once. A failed load
  // only leaves the labels off: the Documents tab shows every concern.
  const [concerns, setConcerns] = useState<Map<number, Concern>>(new Map())
  useEffect(() => {
    let live = true
    api.patientConcerns(patientId, 'open').then(
      (open) => live && setConcerns(new Map(open.flatMap((c) => (c.fact_id === null ? [] : [[c.fact_id, c] as const])))),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [patientId])
  useEffect(() => {
    if (!searching && closedSearch.current) {
      closedSearch.current = false
      searchButton.current?.focus()
    }
  }, [searching])

  if (error) {
    return (
      <StateMessage variant="error" onRetry={() => { setError(null); setAttempt((n) => n + 1) }}>
        {error}
      </StateMessage>
    )
  }
  if (facts === null) return <StateMessage variant="loading" label="Loading the facts" rows={4} />
  if (facts.length === 0) {
    return (
      <>
        <StateMessage
          variant="empty"
          title="No facts yet"
          action={<Link to={`/patients/${patientId}/documents`}>Go to Documents</Link>}
        >
          Facts appear here once a document on the Documents tab has been read.
        </StateMessage>
        <section className="card">
          <EvidenceSearch patientId={patientId} />
        </section>
      </>
    )
  }

  const all = facts
  const documents = documentsOf(all)
  const showing: Filter = filter ?? 'all'
  const matches = FILTERS.find((option) => option.id === showing)!.matches
  // This document's facts in the list's order, grouped by kind.
  const inDocument = inReviewOrder(all).filter((fact) => fact.document_id === documentId)
  /** The rows drawn, in order: this document's facts that pass the filter (or were
   * decided since it was chosen), outside folded groups. Next, Previous and "Fact N of
   * M" follow them. */
  const rowsOf = (list: ReviewFact[], keep: ReadonlySet<number>) =>
    inReviewOrder(list).filter(
      (fact) =>
        fact.document_id === documentId && (matches(fact) || keep.has(fact.id)) && !folded.has(fact.current.kind),
    )
  const listed = inDocument.filter((fact) => matches(fact) || kept.has(fact.id))
  const shown = rowsOf(all, kept)
  const selected = shown.find((fact) => fact.id === selectedId) ?? shown[0]
  const position = selected ? shown.indexOf(selected) : -1

  function closeSearch() {
    closedSearch.current = true
    setSearching(false)
  }

  function chooseFilter(next: Filter) {
    setFilter(next)
    storeFilter(next)
    setKept(new Set())
    setEditing(null)
  }

  function toggleGroup(kind: FactKind) {
    setFolded((old) => {
      const next = new Set(old)
      if (next.has(kind)) next.delete(kind)
      else next.add(kind)
      return next
    })
  }

  function focusCard(id: number) {
    setFocusOn((old) => ({ id, request: (old?.request ?? 0) + 1 }))
  }

  function chooseDocument(id: number) {
    setDocumentId(id)
    setEditing(null)
    const inDocument = inReviewOrder(all).filter((fact) => fact.document_id === id)
    setSelectedId((inDocument.find(waiting) ?? inDocument[0])?.id ?? null)
  }

  /** Select a fact. A form belongs to the open row, so choosing another fact closes it
   * unsent. */
  function selectFact(id: number) {
    setSelectedId(id)
    if (editing && editing.id !== id) setEditing(null)
  }

  function replace(changed: ReviewFact): ReviewFact[] {
    const next = all.map((fact) => (fact.id === changed.id ? changed : fact))
    setFacts(next)
    reloadPatient()
    return next
  }

  function decided(changed: ReviewFact, verb: Verb) {
    const next = replace(changed)
    const keep = new Set(kept).add(changed.id)
    setKept(keep)
    const name = factText(changed.current)
    setEditing(null)
    setRefused(null)
    setAnnouncement(`${verb}: ${name}.`)
    setUndo({ id: changed.id, verb, name, busy: false, error: null })
    // Move on to the next fact in this document that still waits, below this one or
    // else from the top, and focus follows: to it, or back to this one when none is
    // left (decision raggarwal24/010).
    const rows = rowsOf(next, keep)
    const at = rows.findIndex((fact) => fact.id === changed.id)
    const following = [...rows.slice(at + 1), ...rows.slice(0, at)].find(waiting)
    if (following) setSelectedId(following.id)
    focusCard(following?.id ?? changed.id)
    loadHistory()
  }

  async function undoLast() {
    if (!undo) return
    setUndo({ ...undo, busy: true, error: null })
    try {
      const reopened = await api.reopenFact(undo.id)
      replace(reopened)
      setKept((old) => new Set(old).add(reopened.id))
      setDocumentId(reopened.document_id)
      setSelectedId(reopened.id)
      setEditing(null)
      setUndo(null)
      setAnnouncement(`Undone: ${factText(reopened.current)} waits for review again.`)
      focusCard(reopened.id)
      loadHistory()
    } catch (caught) {
      setUndo({ ...undo, busy: false, error: errorMessage(caught) })
    }
  }

  async function approve(fact: ReviewFact) {
    if (fact.status === 'approved') return
    // Values that failed a check are never approved in one step, by click or by key:
    // the clinician first confirms, in the card, that they checked the original.
    if (fact.needs_acknowledgement) {
      setEditing({ id: fact.id, mode: 'approve' })
      setRefused(null)
      setAnnouncement(`${factText(fact.current)} is Unverified. Confirm that you checked it against the original to approve it.`)
      return
    }
    setBusy(true)
    setRefused(null)
    try {
      decided(await api.approveFact(fact.id), 'Approved')
    } catch (caught) {
      setRefused(errorMessage(caught))
      setBarFocus((old) => ({ action: 'approve', request: (old?.request ?? 0) + 1 }))
    } finally {
      setBusy(false)
    }
  }

  /** One action on the selected fact, from the bar or a key. `byKey` moves focus to
   * the newly selected card on Next and Previous, so focus and selection stay together. */
  function act(action: ReviewAction, byKey = false) {
    if (!selected || busy) return
    if (action === 'next' || action === 'previous') {
      const target = shown[position + (action === 'next' ? 1 : -1)]
      if (!target) return
      selectFact(target.id)
      if (byKey) focusCard(target.id)
      return
    }
    if (action === 'approve') {
      void approve(selected)
      return
    }
    if (action === 'reject' && selected.status === 'rejected') return
    setEditing({ id: selected.id, mode: action })
    setRefused(null)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!canReview || !shortcuts) return
    const action = reviewShortcut(event)
    if (!action) return
    event.preventDefault()
    act(action, true)
  }

  function cancel(mode: Mode) {
    setEditing(null)
    setBarFocus((old) => ({ action: mode, request: (old?.request ?? 0) + 1 }))
  }

  function form(fact: ReviewFact) {
    if (editing?.id !== fact.id) return null
    if (editing.mode === 'approve') {
      return <ConfirmApproval fact={fact} onDone={(changed) => (changed ? decided(changed, 'Approved') : cancel('approve'))} />
    }
    if (editing.mode === 'correct') {
      return <CorrectionForm fact={fact} onDone={(changed) => (changed ? decided(changed, 'Corrected') : cancel('correct'))} />
    }
    return <RejectForm fact={fact} onDone={(changed) => (changed ? decided(changed, 'Rejected') : cancel('reject'))} />
  }

  const pages = [...new Set(inDocument.map((fact) => fact.extracted.page))].sort((a, b) => a - b)
  const groups = KIND_ORDER.map((kind) => ({ kind, facts: listed.filter((fact) => fact.current.kind === kind) })).filter(
    (group) => group.facts.length > 0,
  )
  const counts: Record<Filter, number> = {
    waiting: inDocument.filter(waiting).length,
    verified: inDocument.filter(verified).length,
    all: inDocument.length,
  }

  /** What ends the selected fact's open row: for a clinician the review bar and the
   * open form; for anyone else the line that says who decides. */
  function openRow(fact: ReviewFact) {
    if (!canReview) {
      return <p className="fact-review__readonly">Only a clinician can approve, correct or reject a fact.</p>
    }
    return (
      <>
        <ReviewActionBar
          name={factText(fact.current)}
          status={fact.status}
          position={position + 1}
          total={shown.length}
          busy={busy}
          onAction={(action) => act(action)}
          shortcuts={shortcuts}
          onShortcutsChange={setShortcuts}
          focus={barFocus}
          refused={refused}
          undo={
            undo && {
              message: `${undo.verb}: ${undo.name}.`,
              label: `Undo ${UNDOING[undo.verb]} ${undo.name}`,
              busy: undo.busy,
              error: undo.error,
              onUndo: () => void undoLast(),
              onDismiss: () => setUndo(null),
            }
          }
        />
        {form(fact)}
      </>
    )
  }

  return (
    <>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      <div className="grid-12 fact-review">
        {/* Source on the left, first in the DOM so Tab reaches it first; the facts after
            it, one tab stop each (record sbhargava24/023). Under 1024 px the source sits
            above the facts. */}
        <div className="col-6 fact-review__source">
          {/* With several documents the picker is the viewer's title (decision
              ymarwaha/034); with one, the viewer shows the file name. */}
          {(() => {
            const picker = documents.length > 1 && (
              <div className="fact-review__picker">
                <Field label="Document" labelHidden>
                  {(control) => (
                    <select
                      {...control}
                      value={documentId ?? ''}
                      title={documents.find((document) => document.id === documentId)?.filename}
                      onChange={(event) => chooseDocument(Number(event.target.value))}
                    >
                      {documents.map((document) => (
                        <option key={document.id} value={document.id}>
                          {/* The open document's own count is the Waiting chip's; leaving it
                              off keeps its file name whole in the closed picker. */}
                          {document.id === documentId
                            ? document.filename
                            : `${document.filename} (${document.waiting} waiting)`}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              </div>
            )
            const quoted = selected ?? inDocument[0]
            return quoted ? (
              <SourceViewer fact={quoted} quotes={inDocument} pages={pages} leading={picker || undefined} />
            ) : (
              picker
            )
          })()}
        </div>
        <div className="col-6 fact-review__work" onKeyDown={onKeyDown}>
          <section className="card card--raised card--flush fact-review__facts" aria-labelledby="fact-review-heading">
            <div className="fact-review__header">
              <div className="fact-review__title">
                <h2 id="fact-review-heading">
                  Extracted facts <span className="num fact-review__total">({inDocument.length})</span>
                </h2>
                {/* The rule that matters most about this list, kept out of the way: its
                    words are the icon's name and show in a tip. It is a tab stop so the
                    keyboard can read the tip too. */}
                <span className="fact-review__info has-tip" tabIndex={0}>
                  <Info aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                  <Tip placement="start" names>
                    Only verified or corrected facts are used in the summary.
                  </Tip>
                </span>
              </div>
              {/* What the list shows: a segmented control of toggle buttons. */}
              <div className="fact-filter" role="group" aria-label="Show facts">
                {FILTERS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className="fact-filter__option"
                    aria-pressed={showing === option.id}
                    onClick={() => chooseFilter(option.id)}
                  >
                    {option.label}
                    {option.more && <span className="visually-hidden">{option.more}</span>}{' '}
                    <span className="num fact-filter__count">({counts[option.id]})</span>
                  </button>
                ))}
              </div>
              {!searching && (
                <button
                  ref={searchButton}
                  type="button"
                  className="fact-review__search has-tip"
                  onClick={() => setSearching(true)}
                  aria-label="Search documents"
                >
                  <Search aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                  <Tip>Search documents</Tip>
                </button>
              )}
            </div>
            {searching && <EvidenceSearch patientId={patientId} onClose={closeSearch} />}
            {historyError && (
              <div className="fact-review__history-error">
                <StateMessage variant="error" onRetry={loadHistory}>
                  The facts’ history could not be loaded: {historyError}
                </StateMessage>
              </div>
            )}
            <div className="fact-review__table">
              {groups.length === 0 && (
                <p className="fact-review__none">
                  {showing === 'waiting' ? 'Nothing waits for review in this document.' : 'No verified facts in this document yet.'}{' '}
                  <button type="button" className="fact-review__show-all" onClick={() => chooseFilter('all')}>
                    Show all facts
                  </button>
                </p>
              )}
              {groups.map((group) => {
                const open = !folded.has(group.kind)
                const groupWaiting = group.facts.filter(waiting).length
                return (
                  <div key={group.kind} className="fact-review__group">
                    {/* The heading is a disclosure: it folds the group's rows. */}
                    <h3 className="fact-review__group-heading" id={`fact-group-${group.kind}`}>
                      <button
                        type="button"
                        className="fact-review__group-toggle"
                        aria-expanded={open}
                        aria-controls={`fact-list-${group.kind}`}
                        onClick={() => toggleGroup(group.kind)}
                      >
                        <ChevronDown className="fact-review__group-chevron" aria-hidden="true" focusable="false" size={18} />
                        {kindName(group.kind, 2)} <span className="num fact-review__group-count">{group.facts.length}</span>
                        {/* The count once; how many wait only when that is a different
                            number (under the Waiting filter it never is). */}
                        {groupWaiting > 0 && groupWaiting < group.facts.length && (
                          <span className="fact-review__group-waiting">
                            {' · '}
                            <span className="num">{groupWaiting}</span> waiting
                          </span>
                        )}
                      </button>
                    </h3>
                    <ol
                      id={`fact-list-${group.kind}`}
                      className="fact-review__list plain-list"
                      aria-labelledby={`fact-group-${group.kind}`}
                      hidden={!open}
                    >
                      {open &&
                        group.facts.map((fact) => (
                          <li key={fact.id}>
                            <FactCard
                              fact={fact}
                              selected={fact.id === selected?.id}
                              onSelect={() => selectFact(fact.id)}
                              focusRequest={focusOn?.id === fact.id ? focusOn.request : 0}
                              history={history?.get(fact.id)}
                              concern={concerns.get(fact.id)}
                            >
                              {fact.id === selected?.id && openRow(fact)}
                            </FactCard>
                          </li>
                        ))}
                    </ol>
                  </div>
                )
              })}
            </div>
          </section>
        </div>
      </div>
    </>
  )
}

/** The facts in the order the list draws them: by document as the API sends them, then
 * grouped by kind in `KIND_ORDER` (diagnoses, allergies, medications, lab results),
 * keeping the extraction order inside a group. */
function inReviewOrder(facts: ReviewFact[]): ReviewFact[] {
  const documentRank = new Map<number, number>()
  for (const fact of facts) if (!documentRank.has(fact.document_id)) documentRank.set(fact.document_id, documentRank.size)
  return facts
    .map((fact, index) => ({ fact, index }))
    .sort(
      (a, b) =>
        documentRank.get(a.fact.document_id)! - documentRank.get(b.fact.document_id)! ||
        KIND_ORDER.indexOf(a.fact.current.kind) - KIND_ORDER.indexOf(b.fact.current.kind) ||
        a.index - b.index,
    )
    .map(({ fact }) => fact)
}

/** The documents that have facts, in the order the facts come, with how many wait. */
function documentsOf(facts: ReviewFact[]): { id: number; filename: string; waiting: number }[] {
  const byId = new Map<number, { id: number; filename: string; waiting: number }>()
  for (const fact of facts) {
    const document = byId.get(fact.document_id) ?? {
      id: fact.document_id,
      filename: fact.document_filename,
      waiting: 0,
    }
    if (waiting(fact)) document.waiting += 1
    byId.set(fact.document_id, document)
  }
  return [...byId.values()]
}

// --- approve an Unverified fact --------------------------------------------------------

/** The extra step before approving a fact whose values failed a check: it names the
 * reasons, links the original page, and sends `acknowledge_unverified` only from
 * **Approve anyway**. Focus starts on the reasons, not the button, so the reasons are
 * read first and a second Enter cannot approve by accident. */
function ConfirmApproval({ fact, onDone }: { fact: ReviewFact; onDone: (changed: ReviewFact | null) => void }) {
  const [note, setNote] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const reasons = useRef<HTMLDivElement>(null)
  const page = fact.extracted.page

  useEffect(() => reasons.current?.focus(), [])
  useRefusalFocus(form, refused)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSending(true)
    setRefused(null)
    try {
      onDone(await api.approveFact(fact.id, note.trim() || null, true))
    } catch (caught) {
      setRefused(errorMessage(caught))
      setSending(false)
    }
  }

  return (
    <form ref={form} className="fact-review__form" onSubmit={submit} aria-label={`Confirm approving ${factText(fact.current)}`}>
      <div ref={reasons} tabIndex={-1} className="fact-review__confirm">
        <p>
          <TriangleAlert className="fact-review__confirm-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
          <strong>This fact is Unverified.</strong>{' '}
          {fact.problems.length > 0 ? fact.problems.join(' ') : 'A check on this fact failed.'}
        </p>
        <p>
          Approving accepts the AI’s reading as it is: {factText(fact.extracted)}. Check it against the
          original first.
        </p>
      </div>
      <p>
        <a href={documentPageUrl(fact.document_id, page)} target="_blank" rel="noreferrer">
          Open the original, page {page}
        </a>
      </p>
      {refused && <Notice tone="error">{refused}</Notice>}
      <NoteField note={note} onChange={setNote} hint="What you checked, for example “seen on the scanned page”. Kept in the audit log." />
      <div className="button-row">
        <Button type="submit" variant="primary" disabled={sending}>
          Approve anyway
        </Button>
        <Button onClick={() => onDone(null)} disabled={sending}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

// --- correct and reject ----------------------------------------------------------------

/** The fields a clinician can correct for each kind; the kind itself never changes. */
const FIELDS: Record<FactKind, { key: keyof FactValues; label: string; type: 'text' | 'number' }[]> = {
  medication: [
    { key: 'dose', label: 'Dose', type: 'number' },
    { key: 'dose_unit_text', label: 'Dose unit', type: 'text' },
    { key: 'frequency', label: 'Frequency', type: 'text' },
    { key: 'route', label: 'Route', type: 'text' },
  ],
  allergy: [{ key: 'reaction', label: 'Reaction', type: 'text' }],
  diagnosis: [],
  lab_result: [
    { key: 'value', label: 'Value', type: 'number' },
    { key: 'value_unit_text', label: 'Unit', type: 'text' },
    { key: 'value_text', label: 'Result in words, when there is no number', type: 'text' },
  ],
}

type Draft = Record<string, string>

function toDraft(values: FactValues): Draft {
  const draft: Draft = {}
  for (const [key, value] of Object.entries(values)) {
    draft[key] = value === null || value === undefined ? '' : String(value)
  }
  return draft
}

/** The draft as the whole `FactValues` the backend wants: blanks become null, numbers
 * become numbers. The backend checks the rest and answers in plain words. */
function fromDraft(kind: FactKind, draft: Draft): FactValues {
  const text = (key: string) => draft[key]?.trim() || null
  const number = (key: string) => (text(key) === null ? null : Number(text(key)))
  return {
    kind,
    name: draft.name.trim(),
    dose: number('dose'),
    dose_unit_text: text('dose_unit_text'),
    frequency: text('frequency'),
    route: text('route'),
    active: draft.active === '' ? null : draft.active === 'true',
    reaction: text('reaction'),
    value: number('value'),
    value_text: text('value_text'),
    value_unit_text: text('value_unit_text'),
    fact_date: text('fact_date'),
  }
}

function CorrectionForm({ fact, onDone }: { fact: ReviewFact; onDone: (changed: ReviewFact | null) => void }) {
  const kind = fact.current.kind
  const [draft, setDraft] = useState<Draft>(() => toDraft(fact.current))
  const [note, setNote] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const first = useRef<HTMLInputElement>(null)
  const form = useRef<HTMLFormElement>(null)

  useEffect(() => first.current?.focus(), [])
  useRefusalFocus(form, refused)

  const set = (key: string) => (value: string) => setDraft((old) => ({ ...old, [key]: value }))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSending(true)
    setRefused(null)
    try {
      onDone(await api.correctFact(fact.id, fromDraft(kind, draft), note.trim() || null))
    } catch (caught) {
      setRefused(errorMessage(caught))
      setSending(false)
    }
  }

  return (
    <form ref={form} className="fact-review__form" onSubmit={submit} aria-label={`Correct ${factText(fact.current)}`}>
      <p className="fact-review__form-lead">
        Correct the {kindName(kind, 1).toLowerCase()}. The AI’s values are kept beside yours.
      </p>
      {refused && <Notice tone="error">{refused}</Notice>}
      <div className="fact-review__fields">
        <Field label="Name" required>
          {(control) => (
            <input ref={first} {...control} value={draft.name} onChange={(e) => set('name')(e.target.value)} />
          )}
        </Field>
        {FIELDS[kind].map((field) => (
          <Field key={field.key} label={field.label}>
            {(control) => (
              <input
                {...control}
                type={field.type}
                step={field.type === 'number' ? 'any' : undefined}
                value={draft[field.key]}
                onChange={(e) => set(field.key)(e.target.value)}
              />
            )}
          </Field>
        ))}
        {kind === 'medication' && (
          <Field label="Taking it now?">
            {(control) => (
              <select {...control} value={draft.active} onChange={(e) => set('active')(e.target.value)}>
                <option value="">Not stated</option>
                <option value="true">Yes</option>
                <option value="false">No, stopped</option>
              </select>
            )}
          </Field>
        )}
        <Field label="Date">
          {(control) => (
            <input {...control} type="date" value={draft.fact_date} onChange={(e) => set('fact_date')(e.target.value)} />
          )}
        </Field>
      </div>
      <NoteField note={note} onChange={setNote} hint="Why you corrected it. Kept in the audit log." />
      <div className="button-row">
        <Button type="submit" variant="primary" disabled={sending}>
          Save correction
        </Button>
        <Button onClick={() => onDone(null)} disabled={sending}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function RejectForm({ fact, onDone }: { fact: ReviewFact; onDone: (changed: ReviewFact | null) => void }) {
  const [note, setNote] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  useRefusalFocus(form, refused)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSending(true)
    setRefused(null)
    try {
      onDone(await api.rejectFact(fact.id, note.trim() || null))
    } catch (caught) {
      setRefused(errorMessage(caught))
      setSending(false)
    }
  }

  return (
    <form ref={form} className="fact-review__form" onSubmit={submit} aria-label={`Reject ${factText(fact.current)}`}>
      <p className="fact-review__form-lead">A rejected fact stays out of the summary and the timeline. You can change this later.</p>
      {refused && <Notice tone="error">{refused}</Notice>}
      <NoteField note={note} onChange={setNote} hint="Why it is wrong, for example “not in this document”." autoFocus />
      <div className="button-row">
        <Button type="submit" variant="primary" disabled={sending}>
          Reject fact
        </Button>
        <Button onClick={() => onDone(null)} disabled={sending}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function NoteField({
  note,
  onChange,
  hint,
  autoFocus,
}: {
  note: string
  onChange: (note: string) => void
  hint: string
  autoFocus?: boolean
}) {
  return (
    <Field label="Note" hint={hint}>
      {(control) => (
        <textarea
          {...control}
          rows={2}
          maxLength={NOTE_MAX}
          autoFocus={autoFocus}
          value={note}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  )
}

/** After the server refuses a form, put focus back on its submit button, which was
 * disabled while sending and so let focus fall to the page. The refusal itself is
 * announced by its `Notice`. */
function useRefusalFocus(form: RefObject<HTMLFormElement | null>, refused: string | null) {
  useEffect(() => {
    if (refused) form.current?.querySelector<HTMLElement>('button[type="submit"]')?.focus()
  }, [form, refused])
}
