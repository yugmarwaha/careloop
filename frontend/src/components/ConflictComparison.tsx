import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import {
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

/** One possible conflict as a row of the review queue (proposal section 5), a region
 * named by its subject. Collapsed, a 48 px line: the severity badge with the rule code in
 * mono, the subject as an `<h2>` with what the rule found, the source files, the status,
 * who decided and when, and a chevron (**Show details** / **Hide details**, which the
 * whole line answers to) with **Reopen** for a decided one. Opened: one alert sentence and
 * the reasons, the sources side by side (each a file · page header, the fact in words, a
 * field table whose differing cells are amber with an icon and hidden words, and its quote
 * in a `SourceViewer`), then the history and the note with **Mark resolved** and
 * **Dismiss**.
 *
 * An open conflict starts opened and a decided one closed, its last decision kept in view
 * under the line; the reader's toggle holds until the status changes. CareLoop never says
 * which source is right, and nothing here changes a fact (decisions `dgupta57/025`,
 * `ymarwaha/021`, `ymarwaha/025`, `sbhargava24/023`). */
export function ConflictComparison({
  conflict,
  canDecide,
  refusal,
  headingRef,
  onDecided,
  onReopened,
  onDecidedElsewhere,
}: ConflictComparisonProps) {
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
  // The row's edge: the tier while open; green once resolved, grey once dismissed.
  const tone = open ? rule.tier : conflict.status === 'resolved' ? 'human' : 'neutral'

  return (
    <section
      className={`conflict-row conflict-row--${tone}${open ? '' : ' conflict-row--decided'}${expanded ? ' conflict-row--expanded' : ''}`}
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
        </div>
        <div className="conflict-row__decider num">
          {conflict.decision && (
            <>
              <span className="visually-hidden">Decided by </span>
              {shortName(conflict.decision.decider_name)} · {formatDate(conflict.decision.decided_at)}
            </>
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
        {expanded && <Details conflict={conflict} />}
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

/** The opened row: the alert and its reasons, then the sources side by side. The alert
 * takes the rule's tier while the conflict is open and grey once it is decided. A C5's
 * reasons are the model's words, so they carry the AI marker. */
function Details({ conflict }: { conflict: Conflict }) {
  const differs = differingLabels(conflict.facts)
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
      <div className={`conflict-sides conflict-sides--${conflict.facts.length === 1 ? 'one' : 'two'}`}>
        {conflict.facts.map((fact, index) => (
          <Side key={fact.id} fact={fact} letter={String.fromCharCode(65 + index)} differs={differs} />
        ))}
      </div>
    </>
  )
}

/** One source of a conflict: a file · page header, the fact in words, its fields, the
 * generic name and class the rules compared, and its quote on its page. The quote came
 * from an uploaded file: `SourceViewer` renders it as text. */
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
      <div className="conflict-side__source">
        <SourceViewer fact={fact} quotes={[fact]} />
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
  const noteInput = useRef<HTMLTextAreaElement>(null)

  async function run(event: MouseEvent<HTMLButtonElement>, send: () => Promise<void>) {
    if (sending.current) return
    const button = event.currentTarget
    sending.current = true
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
    }
  }

  return { noteError, error, noteInput, run }
}

/** The decision area: the one note and the two decisions, **Mark resolved** the
 * primary. Both need a note; the backend checks it and says
 * why in plain words, so the form sends what was typed and shows the answer. */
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
  const { noteError, error, noteInput, run } = useConflictAction(onDecidedElsewhere)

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
      <Field
        label="Note"
        hint="Say what you confirmed, or why this is not a conflict."
        error={noteError ?? undefined}
        required
      >
        {(control) => (
          <textarea {...control} ref={noteInput} rows={2} maxLength={NOTE_MAX} value={note}
            onChange={(event) => setNote(event.target.value)} />
        )}
      </Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="button-row conflict-row__buttons">
        <Button variant="primary" icon={CircleCheck} onClick={(event) => decide('resolve', event)}
          aria-label={`Mark resolved: ${subject}`}>
          Mark resolved
        </Button>
        <Button icon={Ban} onClick={(event) => decide('dismiss', event)} aria-label={`Dismiss: ${subject}`}>
          Dismiss
        </Button>
      </div>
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
      {error && <Notice tone="error">{error}</Notice>}
      <div className="button-row conflict-row__buttons">
        <Button variant="primary" icon={RotateCcw}
          onClick={(event) => run(event, async () => onReopened(await api.reopenConflict(conflict.id, note)))}
          aria-label={`Reopen conflict: ${subject}`}>
          Reopen conflict
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}
