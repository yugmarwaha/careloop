import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import {
  Ban,
  ChevronDown,
  ChevronRight,
  CircleCheck,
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
import { CONFLICT_RULES, conflictAlert, conflictSubject, TIER_ICON } from './conflictSeverity'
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

/** One possible conflict as a row of the Possible conflicts list (proposal section 5):
 * a dense line in the `.conflict-columns` grid the page's column header shares
 * (Severity with the rule code in mono, the subject as an `<h2>`, the source files,
 * Status, Decided by, then **Show** or **Hide**), and under it the opened row: the alert
 * (hazard, instruction, consequence), the reasons, the one or two sources side by side,
 * each with its field table (the fields that differ amber, with words and an icon), its
 * quote in a `SourceViewer` and the names the rules compared, then the history and the
 * note with **Mark resolved** and **Dismiss**.
 *
 * An open conflict is opened by default and a decided one closed, showing its history
 * and **Reopen**; **Show** or **Hide** changes that until the status changes. The whole
 * line toggles on a click, with **Show** or **Hide** its one tab stop besides **Reopen**.
 * CareLoop never says which source is right, and nothing here changes a fact (decisions
 * `dgupta57/025`, `ymarwaha/021`, `ymarwaha/025`, `sbhargava24/023`). */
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

  const tierClass = open
    ? `conflict-card--${rule.tier}`
    : `conflict-card--${conflict.status === 'resolved' ? 'human' : 'neutral'}`

  return (
    <section
      className={`conflict-card ${tierClass}${open ? '' : ' conflict-card--decided'}`}
      aria-labelledby={headingId}
    >
      <div className="conflict-columns conflict-card__line">
        <div className="conflict-card__cell conflict-card__severity">
          <span className="conflict-card__label">Severity </span>
          {open ? (
            <StatusLabel tone={rule.tier} icon={TierIcon}>
              {rule.label}
            </StatusLabel>
          ) : (
            // Decided, so no longer a live risk: the same words and shape, without colour.
            <span className="conflict-card__severity-decided">
              <TierIcon className="conflict-card__icon" aria-hidden="true" focusable="false" size={16} />
              {rule.label}
            </span>
          )}
          <span className="visually-hidden">, rule </span>
          <span className="mono conflict-card__rule">{conflict.rule}</span>
        </div>
        <div className="conflict-card__cell">
          {/* Focusable from code only: decisions move focus here (decision raggarwal24/010). */}
          <h2 id={headingId} ref={headingRef} tabIndex={-1} className="conflict-card__subject">
            {subject}
          </h2>
        </div>
        <div className="conflict-card__cell conflict-card__files">
          <span className="conflict-card__label">Sources </span>
          {sourcesOf(conflict).map((source) => (
            <span key={source} className="conflict-card__file">
              <FileText className="conflict-card__icon" aria-hidden="true" focusable="false" size={16} />
              {source}
            </span>
          ))}
        </div>
        <div className="conflict-card__cell">
          <span className="conflict-card__label">Status </span>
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
        <div className="conflict-card__cell conflict-card__decider">
          {conflict.decision && (
            <>
              <span className="conflict-card__label">Decided by </span>
              {shortName(conflict.decision.decider_name)} · {formatDate(conflict.decision.decided_at)}
            </>
          )}
        </div>
        <div className="conflict-card__cell conflict-card__actions">
          <Button
            variant="quiet"
            size="small"
            icon={expanded ? ChevronDown : ChevronRight}
            className="conflict-card__toggle"
            aria-expanded={expanded}
            aria-controls={detailsId}
            aria-label={`${expanded ? 'Hide' : 'Show'} details: ${subject}`}
            onClick={() => setToggled({ status: conflict.status, shown: !expanded })}
          >
            {expanded ? 'Hide' : 'Show'}
          </Button>
          {canDecide && !open && (
            <Button
              ref={reopenButton}
              size="small"
              icon={RotateCcw}
              aria-expanded={reopening}
              aria-controls={reopening ? reopenId : undefined}
              aria-label={`Reopen: ${subject}`}
              onClick={() => setReopeningIn(conflict.status)}
            >
              Reopen
            </Button>
          )}
        </div>
      </div>

      {/* A decided row keeps its decision in view: who, when and the note. */}
      {!open && history && <div className="conflict-card__history">{history}</div>}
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
        <div className="conflict-card__refusal">
          <Notice tone="error">{refusal}</Notice>
        </div>
      )}

      <div id={detailsId} className="conflict-card__body" hidden={!expanded}>
        {expanded && <Details conflict={conflict} />}
        {open && history && <div className="conflict-card__history">{history}</div>}
        {canDecide && open && (
          <DecisionForm
            conflict={conflict}
            subject={subject}
            onDecided={onDecided}
            onDecidedElsewhere={onDecidedElsewhere}
          />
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

/** The opened row: the alert, then the sources side by side. The alert takes the rule's
 * tier while the conflict is open and grey once it is decided. A C5's reasons are the
 * model's words, so they carry the AI marker. */
function Details({ conflict }: { conflict: Conflict }) {
  const differs = differingLabels(conflict.facts)
  const rule = CONFLICT_RULES[conflict.rule]
  const tone = conflict.status === 'open' ? rule.tier : 'neutral'
  const Icon = TIER_ICON[rule.tier]
  const alert = conflictAlert(conflict)
  const byModel = conflict.rule === 'C5'
  return (
    <>
      <div className={`conflict-alert conflict-alert--${tone}`}>
        <Icon className="conflict-alert__icon" aria-hidden="true" focusable="false" size={20} />
        <div className="conflict-alert__body">
          <p className="conflict-alert__text">
            {alert.hazard} {alert.instruction} {alert.consequence}
          </p>
          <div className={byModel ? 'conflict-card__why conflict-card__why--ai' : 'conflict-card__why'}>
            <p className="small conflict-card__why-label">
              {byModel ? 'Why the AI flagged it (AI-suggested, not checked)' : 'Why the rules flagged it'}
            </p>
            <ul className="plain-list conflict-card__reasons">
              {conflict.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <div className="grid-12 conflict-card__sides">
        {conflict.facts.map((fact) => (
          <Side key={fact.id} fact={fact} differs={differs} />
        ))}
      </div>
    </>
  )
}

/** One source of a conflict: what the fact says now, its fields, its quote on its page,
 * and the generic name and class the rules compared. The quote came from an uploaded
 * file: `SourceViewer` renders it as text. */
function Side({ fact, differs }: { fact: ReviewFact; differs: Set<string> }) {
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
    <div className="col-6 conflict-side">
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
      {matched && <p className="small muted conflict-side__matched">Compared by {matched}.</p>}
      <div className="conflict-side__source">
        <SourceViewer fact={fact} quotes={[fact]} />
      </div>
    </div>
  )
}

/** One field. A value that differs from the other source is amber with a triangle and
 * the words "differs from the other source" under it; a screen reader hears them in
 * brackets after the value, so the colour never carries the meaning alone. */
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
        {differs && (
          <TriangleAlert className="conflict-fields__icon" aria-hidden="true" focusable="false" size={16} />
        )}
        {value}
        {differs && (
          <span className="conflict-fields__note">
            <span className="visually-hidden"> (</span>differs from the other source
            <span className="visually-hidden">)</span>
          </span>
        )}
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
    <div className="conflict-card__decision">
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
      <div className="button-row">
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
    <div id={id} className="conflict-card__reopen">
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
      <div className="button-row">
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
