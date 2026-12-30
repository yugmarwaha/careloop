import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  ArrowUpRight,
  X,
  Ban,
  ChevronDown,
  CircleCheck,
  CircleDashed,
  FileText,
  RotateCcw,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import {
  ApiError,
  api,
  errorMessage,
  NOTE_MAX,
  type Conflict,
  type ConflictStatus,
  type FactValues,
  type ReviewFact,
  type PatientDocument,
} from '../api/client'
import { drugClassName, factText, kindName } from '../facts'
import { formatDate, shortName } from '../format'
import { CONFLICT_RULES, conflictAlert, conflictSubject, TIER_ICON, TIER_LABEL } from './conflictSeverity'
import { AuditTrailStrip, type AuditEvent } from './AuditTrailStrip'
import { Button } from './Button'
import { Field } from './Field'
import { Notice } from './Notice'
import { SourceViewer } from './SourceViewer'
import { StatusLabel, type Tone } from './StatusLabel'
import { revealBelow } from '../reveal'
import './ConflictComparison.css'

const DECIDED: Record<'resolved' | 'dismissed', { tone: Tone; icon: LucideIcon; label: string }> = {
  resolved: { tone: 'human', icon: CircleCheck, label: 'Resolved' },
  dismissed: { tone: 'neutral', icon: Ban, label: 'Dismissed' },
}

// --- the field table --------------------------------------------------------------------

/** One row of a source's field table. `compare` is what is compared with the other
 * source's row of the same label; `amount` and `unit` let the magnitude read first. */
interface FieldRow {
  label: string
  compare: string
  amount?: string
  unit?: string
}

const NOT_STATED = 'Not stated'

/** The fields a clinician compares for each kind, from the values in use now. A missing
 * one is said ("Not stated"), since a gap is often the conflict (C4). */
function fieldsOf(values: FactValues): FieldRow[] {
  const text = (label: string, value: string | null): FieldRow => ({ label, compare: value?.trim() || NOT_STATED })
  const amount = (label: string, value: number | null, unit: string | null): FieldRow =>
    value === null
      ? text(label, null)
      : { label, compare: `${value} ${unit ?? ''}`.trim(), amount: String(value), unit: unit ?? 'no unit' }
  switch (values.kind) {
    case 'medication':
      return [
        amount('Dose', values.dose, values.dose_unit_text),
        text('Frequency', values.frequency),
        text('Route', values.route),
        text('Status', values.active === null ? null : values.active ? 'Active' : 'Stopped'),
      ]
    case 'allergy':
      return [text('Reaction', values.reaction)]
    case 'lab_result':
      return values.value === null
        ? [text('Result', values.value_text)]
        : [amount('Result', values.value, values.value_unit_text)]
    case 'diagnosis':
      return values.fact_date ? [text('Date', values.fact_date)] : []
  }
}

/** The labels whose values differ between the two sources, for rows both sides have. */
function differingLabels(facts: ReviewFact[]): Set<string> {
  const differs = new Set<string>()
  if (facts.length !== 2) return differs
  const [a, b] = facts.map((fact) => fieldsOf(fact.current))
  for (const row of a) {
    const other = b.find((candidate) => candidate.label === row.label)
    if (other && other.compare.toLowerCase() !== row.compare.toLowerCase()) differs.add(row.label)
  }
  return differs
}

// --- the row ----------------------------------------------------------------------------

export interface ConflictComparisonProps {
  documents?: ReadonlyMap<number, PatientDocument>
  linkedDocument?: number | null
  initialDock?: boolean
  conflict: Conflict
  /** A clinician assigned to the patient: shows the decision form, or **Reopen**. */
  canDecide: boolean
  /** Why the last action was refused because another clinician acted first. */
  refusal: string | null
  /** The `<h2>`, so the page can move focus to it after an action. */
  headingRef: (heading: HTMLHeadingElement | null) => void
  onDecided: (changed: Conflict, words: 'Resolved' | 'Dismissed') => void
  onReopened: (changed: Conflict) => void
  /** A 409: another clinician acted first. The page reloads the list. */
  onDecidedElsewhere: (message: string) => void
}

/** One row per conflict. The source dock is local to the row so a decision can
 * never appear alongside another conflict's evidence. */
export function ConflictComparison({
  conflict,
  canDecide,
  documents,
  linkedDocument,
  initialDock = true,
  refusal,
  headingRef,
  onDecided,
  onReopened,
  onDecidedElsewhere,
}: ConflictComparisonProps) {
  const dateOf = (fact: ReviewFact) => documents?.get(fact.document_id)?.document_date || fact.current.fact_date
  const facts = [...conflict.facts].sort((a, b) => (dateOf(b) ?? '').localeCompare(dateOf(a) ?? ''))
  const differs = differingLabels(facts)
  const distinctDates = new Set(facts.map(dateOf)).size === facts.length && facts.every(dateOf)
  const [selection, select] = useState<number | null | undefined>(initialDock ? undefined : null)
  const selected = selection === undefined
    ? facts.find((fact) => fact.document_id === linkedDocument) ?? facts[0]
    : facts.find((fact) => fact.id === selection)
  const sourceButtons = useRef(new Map<number, HTMLButtonElement>())
  const nextSource = selected && facts.length > 1 ? facts[(facts.indexOf(selected) + 1) % facts.length] : null

  const main = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLElement>(null)
  // The height the dock had when closed, which its empty place keeps.
  const [held, setHeld] = useState<number>()
  // Counts the sources opened from the ledger, each shown once it is drawn.
  const [opened, setOpened] = useState(0)
  useEffect(() => {
    if (opened) revealBelow(dock.current, main.current)
  }, [opened])

  function closeDock() {
    setHeld(dock.current?.offsetHeight || undefined)
    select(null)
    if (selected) sourceButtons.current.get(selected.id)?.focus()
  }

  const headingId = useId()
  const detailsId = useId()
  // The reader's own Show or Hide, kept only for the status it was chosen in: a decision
  // closes the row and a reopening opens it again.
  const [toggled, setToggled] = useState<{ status: ConflictStatus; shown: boolean } | null>(null)
  const subject = conflictSubject(conflict)
  const rule = CONFLICT_RULES[conflict.rule]
  const open = conflict.status === 'open'
  const expanded = toggled?.status === conflict.status ? toggled.shown : open
  const decided = conflict.status === 'open' ? null : DECIDED[conflict.status]
  const TierIcon = TIER_ICON[rule.tier]
  const reopenId = useId()
  // The Reopen note, open only for the status it was opened in, so a reopening that
  // succeeds (or one another clinician made first) leaves no form behind.
  const [reopeningIn, setReopeningIn] = useState<ConflictStatus | null>(null)
  const reopening = !open && reopeningIn === conflict.status
  const reopenButton = useRef<HTMLButtonElement>(null)
  const history = conflict.history.length > 0 && <AuditTrailStrip events={historyEvents(conflict)} />

  return (
    <section
      className={`conflict-row${open ? ` conflict-row--${rule.tier}` : ' conflict-row--decided'}${expanded ? ' conflict-row--expanded' : ''}`}
      aria-labelledby={headingId}
    >
      <div className="conflict-row__line">
        <div className="conflict-row__severity">
          <span className="visually-hidden">Severity </span>
          {open ? (
            <StatusLabel tone={rule.tier} icon={TierIcon}>
              {TIER_LABEL[rule.tier]}
            </StatusLabel>
          ) : (
            // Decided, so no longer a live risk: the same words and shape, without colour.
            <span className="conflict-row__severity-decided">
              <TierIcon aria-hidden="true" focusable="false" size={14} />
              {TIER_LABEL[rule.tier]}
            </span>
          )}
          <span className="visually-hidden">, rule </span>
          <span className="mono conflict-row__rule">{conflict.rule}</span>
        </div>
        <div className="conflict-row__subject">
          {/* Focusable from code only: decisions move focus here (decision raggarwal24/010). */}
          <h2 id={headingId} ref={headingRef} tabIndex={-1} className="conflict-row__title">
            {subject}
          </h2>
          <span className="conflict-row__what">{rule.what}</span>
        </div>
        <div className="conflict-row__files">
          <span className="visually-hidden">Sources </span>
          {sourcesOf(conflict).map((source) => (
            <span key={source} className="conflict-row__file">
              <FileText aria-hidden="true" focusable="false" size={14} />
              <span className="conflict-row__file-name">{source}</span>
            </span>
          ))}
        </div>
        <div className="conflict-row__status">
          <span className="visually-hidden">Status </span>
          {decided === null ? (
            <StatusLabel tone="neutral" icon={null}>
              Open
            </StatusLabel>
          ) : (
            <StatusLabel tone={decided.tone} icon={decided.icon}>
              {decided.label}
            </StatusLabel>
          )}
          {conflict.decision && (
            <span className="conflict-row__decider num">
              <span className="visually-hidden">Decided by </span>
              {shortName(conflict.decision.decider_name)} · {formatDate(conflict.decision.decided_at)}
            </span>
          )}
        </div>
        <div className="conflict-row__actions">
          {canDecide && !open && (
            <Button
              ref={reopenButton}
              variant="quiet"
              size="small"
              icon={RotateCcw}
              className="conflict-row__reopen"
              aria-expanded={reopening}
              aria-controls={reopening ? reopenId : undefined}
              aria-label={`Reopen: ${subject}`}
              onClick={() => setReopeningIn(conflict.status)}
            >
              Reopen
            </Button>
          )}
          {/* Its ::after stretches over the whole line, so a click anywhere on it toggles;
              Reopen sits above that layer. */}
          <button
            type="button"
            className="conflict-row__toggle"
            aria-expanded={expanded}
            aria-controls={detailsId}
            aria-label={`${expanded ? 'Hide' : 'Show'} details: ${subject}`}
            onClick={() => setToggled({ status: conflict.status, shown: !expanded })}
          >
            <ChevronDown aria-hidden="true" focusable="false" size={16} />
          </button>
        </div>
      </div>

      {/* A decided row keeps its decision in view: who, when and the note. */}
      {!open && history && <div className="conflict-row__history">{history}</div>}
      {canDecide && reopening && (
        <ReopenForm
          id={reopenId}
          conflict={conflict}
          subject={subject}
          onReopened={onReopened}
          onDecidedElsewhere={onDecidedElsewhere}
          onCancel={() => {
            setReopeningIn(null)
            reopenButton.current?.focus()
          }}
        />
      )}
      {refusal && (
        <div className="conflict-row__refusal">
          <Notice tone="error">{refusal}</Notice>
        </div>
      )}

      <div id={detailsId} className="conflict-row__body" hidden={!expanded}>
        <div className="conflict-row__main" ref={main}>
          {expanded && (
            <>
              <Details conflict={conflict} />
              <div role="group" aria-label="Sources" className="ledger">
                <div className="ledger__head" aria-hidden="true">
                  <span>Record date</span><span>Recorded statement</span><span>Source</span>
                </div>
                {facts.map((fact, index) => {
                  const date = dateOf(fact)
                  return (
                    <button key={fact.id} type="button" aria-pressed={selected?.id === fact.id}
                      className="ledger__entry" onClick={() => { select(fact.id); setOpened(opened + 1) }}
                      ref={(button) => {
                        if (button) sourceButtons.current.set(fact.id, button)
                        else sourceButtons.current.delete(fact.id)
                      }}>
                      <span className="num">{date ? formatDate(date) : 'Undated'}
                        {date && !documents?.get(fact.document_id)?.document_date
                          ? <small>Fact date</small>
                          : distinctDates && facts.length > 1 && <small>{index ? 'Prior' : 'Latest'}</small>}
                      </span>
                      <span className="ledger__statement">
                        <strong>{fact.extracted.quote}</strong>
                        {fact.status === 'corrected' && (
                          <small>Clinician correction: {factText(fact.current)}</small>
                        )}
                      </span>
                      <span>{fact.document_filename}<small>Page {fact.extracted.page}</small></span>
                      <ArrowUpRight aria-hidden="true" size={16} />
                    </button>
                  )
                })}
              </div>
              <details className="ledger-comparison">
                <summary>Compare fields</summary>
                <div className={`conflict-sides conflict-sides--${facts.length === 1 ? 'one' : 'two'}`}>
                  {facts.map((fact, index) => (
                    <Side key={fact.id} fact={fact} letter={String.fromCharCode(65 + index)} differs={differs} />
                  ))}
                </div>
              </details>
            </>
          )}
          {open && (history || canDecide) && (
            <div className="conflict-row__decide">
              {history && <div className="conflict-row__trail">{history}</div>}
              {canDecide && (
                <DecisionForm
                  conflict={conflict}
                  subject={subject}
                  onDecided={onDecided}
                  onDecidedElsewhere={onDecidedElsewhere}
                />
              )}
            </div>
          )}
        </div>
        {expanded && selected && (
          <aside ref={dock} className="ledger-dock" aria-label="Source document"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !event.defaultPrevented && !event.currentTarget.querySelector('dialog[open]')) {
                closeDock()
              }
            }}>
            <div className="ledger-dock__heading">
              <strong>Source document</strong>
              {nextSource && (
                <button type="button" className="ledger-dock__switch"
                  aria-label={`Switch to ${nextSource.document_filename}, page ${nextSource.extracted.page}`}
                  onClick={() => select(nextSource.id)}>
                  <ArrowLeftRight size={15} aria-hidden="true" />
                  <span>{nextSource.document_filename}</span>
                </button>
              )}
              <button type="button" aria-label="Close source" onClick={closeDock}>
                <X size={17} aria-hidden="true" />
              </button>
            </div>
            <SourceViewer key={selected.id} fact={selected} quotes={[selected]} />
          </aside>
        )}
        {/* Holds the dock's place beside the ledger, so closing it moves nothing. */}
        {expanded && !selected && (
          <div className="ledger-dock ledger-dock--empty" style={{ minHeight: held }}><p>Select a source to read it here.</p></div>
        )}
      </div>
    </section>
  )
}

/** The files a conflict's facts come from, each once: "discharge_lakeview.pdf · p.2". */
function sourcesOf(conflict: Conflict): string[] {
  return [...new Set(conflict.facts.map((fact) => `${fact.document_filename} · p.${fact.extracted.page}`))]
}

/** The conflict's history in the strip's shape, newest first. The history carries no
 * actor id or entry id, which the strip does not show, so the index stands in for both. */
function historyEvents(conflict: Conflict): AuditEvent[] {
  return conflict.history
    .map((event, index) => ({
      id: index,
      created_at: event.at,
      actor_id: 0,
      actor_name: event.actor_name,
      action: event.action,
      target_type: 'conflict',
      target_id: conflict.id,
      details: { note: event.note },
    }))
    .reverse()
}

/** The alert and its reasons. The alert
 * takes the rule's tier while the conflict is open and grey once it is decided. A C5's
 * reasons are the model's words, so they carry the AI marker. */
function Details({ conflict }: { conflict: Conflict }) {
  const rule = CONFLICT_RULES[conflict.rule]
  const tone = conflict.status === 'open' ? rule.tier : 'neutral'
  const Icon = TIER_ICON[rule.tier]
  const byModel = conflict.rule === 'C5'
  return (
    <>
      <div className={`conflict-alert conflict-alert--${tone}`}>
        <Icon className="conflict-alert__icon" aria-hidden="true" focusable="false" size={16} />
        <div className="conflict-alert__body">
          <p className="conflict-alert__text">{conflictAlert(conflict)}</p>
          <div className={byModel ? 'conflict-alert__why conflict-alert__why--ai' : 'conflict-alert__why'}>
            <p className="conflict-alert__why-label">
              {byModel ? (
                <>
                  <CircleDashed aria-hidden="true" focusable="false" size={12} />
                  AI-suggested, not checked
                </>
              ) : (
                'Why flagged'
              )}
            </p>
            <ul className="plain-list conflict-alert__reasons">
              {conflict.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </>
  )
}

/** One source of a conflict: a file · page header, the fact in words, its fields, the
 * generic name and class the rules compared, and the fields that differ. */
function Side({ fact, letter, differs }: { fact: ReviewFact; letter: string; differs: Set<string> }) {
  const rows = fieldsOf(fact.current)
  const generic =
    fact.normalized_name && fact.normalized_name.toLowerCase() !== fact.current.name.toLowerCase()
      ? fact.normalized_name
      : null
  const drugClass = drugClassName(fact.drug_class)
  const matched = [generic && `generic name ${generic}`, drugClass && `class ${drugClass}`]
    .filter(Boolean)
    .join(', ')

  return (
    <div className="conflict-side">
      <div className="conflict-side__head" aria-hidden="true">
        <span className="conflict-side__letter">{letter}</span>
        <FileText aria-hidden="true" focusable="false" size={14} />
        <span className="conflict-side__file">{fact.document_filename}</span>
        <span className="conflict-side__page num">p.{fact.extracted.page}</span>
      </div>
      <div className="conflict-side__summary">
        <p className="conflict-side__fact">
          {kindName(fact.current.kind, 1)}: {factText(fact.current)}
          {fact.status === 'corrected' && ' (corrected by a clinician)'}
        </p>
        {rows.length > 0 && (
          <table className="conflict-fields">
            <caption className="visually-hidden">
              Fields in {fact.document_filename}, page {fact.extracted.page}
            </caption>
            <tbody>
              {rows.map((row) => (
                <FieldLine key={row.label} row={row} differs={differs.has(row.label)} />
              ))}
            </tbody>
          </table>
        )}
        {matched && <p className="conflict-side__matched">Compared by {matched}.</p>}
      </div>
    </div>
  )
}

/** One field. A value that differs from the other source is amber with a triangle, and
 * a screen reader hears "(differs from the other source)" after it, so colour never
 * carries the meaning alone. */
function FieldLine({ row, differs }: { row: FieldRow; differs: boolean }) {
  let value: ReactNode = row.compare
  if (row.amount !== undefined) {
    value = (
      <>
        {row.amount} <span className="conflict-fields__unit">{row.unit}</span>
      </>
    )
  }
  return (
    <tr>
      <th scope="row">{row.label}</th>
      <td className={differs ? 'num conflict-fields__differs' : 'num'}>
        <span className="conflict-fields__value">
          {value}
          {differs && (
            <span className="visually-hidden"> (differs from the other source)</span>
          )}
        </span>
        {differs && <TriangleAlert className="conflict-fields__icon" aria-hidden="true" focusable="false" size={14} />}
      </td>
    </tr>
  )
}

// --- the forms --------------------------------------------------------------------------

/** How every conflict action answers a refusal: 422 on the note, with focus there; 409
 * (someone else acted first) up to the page, which reloads; anything else above the
 * buttons, with focus on the button pressed. */
function useConflictAction(onDecidedElsewhere: (message: string) => void) {
  const [noteError, setNoteError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A ref, not state: it must block a second click before React renders again, and the
  // buttons stay enabled so the one pressed keeps focus after a refusal.
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const noteInput = useRef<HTMLTextAreaElement>(null)

  async function run(event: MouseEvent<HTMLButtonElement>, send: () => Promise<void>) {
    if (sending.current) return
    const button = event.currentTarget
    sending.current = true
    setBusy(true)
    setNoteError(null)
    setError(null)
    try {
      await send()
    } catch (caught: unknown) {
      if (caught instanceof ApiError && caught.status === 422) {
        setNoteError(caught.message)
        noteInput.current?.focus()
      } else if (caught instanceof ApiError && caught.status === 409) {
        onDecidedElsewhere(caught.message)
      } else {
        setError(errorMessage(caught))
        button.focus()
      }
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return { noteError, error, noteInput, run, busy, clearErrors: () => { setNoteError(null); setError(null) } }
}

/** Choose an outcome before drafting its required note. */
function DecisionForm({
  conflict,
  subject,
  onDecided,
  onDecidedElsewhere,
}: {
  conflict: Conflict
  subject: string
  onDecided: (changed: Conflict, words: 'Resolved' | 'Dismissed') => void
  onDecidedElsewhere: (message: string) => void
}) {
  const [note, setNote] = useState('')
  const [choice, setChoice] = useState<'resolve' | 'dismiss' | null>(null)
  const { noteError, error, noteInput, run, busy, clearErrors } = useConflictAction(onDecidedElsewhere)
  const resolveButton = useRef<HTMLButtonElement>(null)
  const dismissButton = useRef<HTMLButtonElement>(null)

  function choose(next: typeof choice) {
    if (busy || next === choice) return
    setChoice(next)
    setNote('')
    clearErrors()
    if (next === null) (choice === 'resolve' ? resolveButton : dismissButton).current?.focus()
  }

  function decide(action: 'resolve' | 'dismiss', event: MouseEvent<HTMLButtonElement>) {
    return run(event, async () => {
      const changed =
        action === 'resolve'
          ? await api.resolveConflict(conflict.id, note)
          : await api.dismissConflict(conflict.id, note)
      onDecided(changed, action === 'resolve' ? 'Resolved' : 'Dismissed')
    })
  }

  return (
    <div className="conflict-row__decision">
      <h3>What did you find?</h3>
      <div className="ledger-choice">
        <button type="button" disabled={busy} ref={resolveButton} aria-pressed={choice === 'resolve'} onClick={() => choose('resolve')}>
          Conflict resolved<small>I verified the discrepancy</small>
        </button>
        <button type="button" disabled={busy} ref={dismissButton} aria-pressed={choice === 'dismiss'} onClick={() => choose('dismiss')}>
          No conflict<small>The records are consistent</small>
        </button>
      </div>
      {choice && (
        <>
          <Field label="Note" hint={choice === 'resolve' ? 'What did you confirm?' : 'Why are the records consistent?'}
            error={noteError ?? undefined} required>
            {(control) => (
              <textarea {...control} readOnly={busy} ref={noteInput} rows={2} maxLength={NOTE_MAX} value={note}
                onChange={(event) => setNote(event.target.value)} />
            )}
          </Field>
          <div className="button-row conflict-row__buttons">
            <Button disabled={busy} onClick={() => choose(null)}>Cancel</Button>
            <Button variant="primary" icon={choice === 'resolve' ? CircleCheck : Ban}
              aria-disabled={busy} onClick={(event) => decide(choice, event)}
              aria-label={`${choice === 'resolve' ? 'Mark resolved' : 'Dismiss'}: ${subject}`}>
              {busy ? 'Saving…' : choice === 'resolve' ? 'Mark resolved' : 'Confirm dismissal'}
            </Button>
          </div>
          {/* Under the buttons, so the one just pressed stays put. */}
          {error && <Notice tone="error">{error}</Notice>}
        </>
      )}
    </div>
  )
}

/** The note for **Reopen**, under a decided row's line: a required note saying why,
 * with focus there when it opens. **Cancel** closes it; the row puts focus back on
 * **Reopen**, which stays in the line while this is open. */
function ReopenForm({
  id,
  conflict,
  subject,
  onReopened,
  onDecidedElsewhere,
  onCancel,
}: {
  id: string
  conflict: Conflict
  subject: string
  onReopened: (changed: Conflict) => void
  onDecidedElsewhere: (message: string) => void
  onCancel: () => void
}) {
  const [note, setNote] = useState('')
  const { noteError, error, noteInput, run } = useConflictAction(onDecidedElsewhere)

  useEffect(() => {
    noteInput.current?.focus()
  }, [noteInput])

  return (
    <div id={id} className="conflict-row__reopen-form">
      <Field
        label="Why reopen"
        hint="Say what changed, such as a new document or a call with the prescriber."
        error={noteError ?? undefined}
        required
      >
        {(control) => (
          <textarea {...control} ref={noteInput} rows={2} maxLength={NOTE_MAX} value={note}
            onChange={(event) => setNote(event.target.value)} />
        )}
      </Field>
      <div className="button-row conflict-row__buttons">
        <Button variant="primary" icon={RotateCcw}
          onClick={(event) => run(event, async () => onReopened(await api.reopenConflict(conflict.id, note)))}
          aria-label={`Reopen conflict: ${subject}`}>
          Reopen conflict
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  )
}
