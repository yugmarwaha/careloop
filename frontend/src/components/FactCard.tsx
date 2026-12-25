import { useEffect, useId, useRef, type ReactNode } from 'react'
import { MessageCircleWarning, TriangleAlert } from 'lucide-react'
import type { Concern, FactValues, ReviewFact } from '../api/client'
import { factText, kindName } from '../facts'
import { formatDate } from '../format'
import { AuditTrailStrip, type AuditEvent } from './AuditTrailStrip'
import { decidedOn, factStatusLabel, LOW_CONFIDENCE, provenance, valueParts } from './factCardParts'
import { StatusLabel } from './StatusLabel'
import { Tip } from './Tip'
import './FactCard.css'

/** A fact's value, with its number in tabular figures and its unit muted, so the
 * magnitude reads first ("**500** mg"). */
function FactValue({ values }: { values: FactValues }) {
  const { lead, amount, unit, tail } = valueParts(values)
  return (
    <>
      {lead}
      {amount !== undefined && (
        <>
          {' '}
          <span className="num fact-card__amount">{amount}</span>
          {unit && (
            <>
              {' '}
              <span className="fact-card__unit">{unit}</span>
            </>
          )}
        </>
      )}
      {tail}
    </>
  )
}

export interface FactCardProps {
  fact: ReviewFact
  /** The fact under review: its row is tinted with an accent edge and opens under it,
   * and its quote is the one the source viewer fills. */
  selected: boolean
  onSelect: () => void
  /** Changes to a new non-zero number when the fact's select button should take focus,
   * such as after a decision moved the review on to this fact. */
  focusRequest?: number
  /** This fact's audit events, newest first. With any, the open row shows them in an
   * `AuditTrailStrip` (which carries the note); without, the review's note. */
  history?: AuditEvent[]
  /** What ends the open row: the review bar and a decision's form, or the nurse's
   * line. Shown only while the fact is selected. */
  children?: ReactNode
  /** The patient's open concern about this fact, from their portal: a "Patient concern"
   * label on the row, and its message in the open row. Answered on the Documents tab. */
  concern?: Concern | null
}

/** One fact for review, as a slim row of the Facts tab's list (proposal section 5,
 * Facts tab; decision ymarwaha/034): a status icon, then the value, which gets the
 * width. The icon's words, who decided and when, and the page it came from are its
 * naming `Tip` ("Verified by P. Nair · 28 Nov 2026 · Source: file, page 2"), shown on
 * hover and while the row has keyboard focus, and read with the row. The selected fact
 * opens under its row as one compact block: the kind above a 20 px value, the AI's
 * reading struck through on a corrected fact, why it is Unverified, its confidence when
 * low, the quote, one muted line with its file, page and who stands behind it, its
 * history, and `children`.
 *
 * The row is not a table row: each fact stays an `<article>` named by its value, which
 * screen-reader users move between by landmark-like navigation and tests find by role.
 * The value is the select button (`aria-pressed`), the row's one tab stop; its cover
 * makes the whole row clickable, as `.data-table__row-link` does. Every string came
 * from the model or a person, and is rendered as text. */
export function FactCard({ fact, selected, onSelect, focusRequest = 0, history, children, concern = null }: FactCardProps) {
  const titleId = useId()
  const select = useRef<HTMLButtonElement>(null)
  const status = factStatusLabel(fact)
  const StatusIcon = status.icon
  const { extracted } = fact
  const lowConfidence = extracted.confidence < LOW_CONFIDENCE
  const decidedByPerson = fact.status === 'approved' || fact.status === 'corrected'
  const decided = decidedOn(fact)

  useEffect(() => {
    if (focusRequest !== 0) select.current?.focus()
  }, [focusRequest])

  const classes = [
    'fact-card',
    `fact-card--${fact.status}`,
    decidedByPerson ? 'fact-card--human' : fact.status === 'rejected' ? 'fact-card--neutral' : 'fact-card--ai',
    selected && 'is-selected',
  ]

  return (
    <article className={classes.filter(Boolean).join(' ')} aria-labelledby={titleId}>
      <div className="fact-card__row">
        <div className={`fact-card__status fact-card__status--${status.tone} has-tip`}>
          <StatusIcon className="fact-card__status-icon" aria-hidden="true" focusable="false" size={18} strokeWidth={2} />
          <Tip placement="start" names>
            <span className="fact-card__status-words">
              {status.words}
              {status.by}
            </span>
            {decided && <> · {decided.date}</>}
            <span className="fact-card__status-source">
              {' '}· Source: {fact.document_filename}, page {extracted.page}
            </span>
          </Tip>
        </div>
        <div className="fact-card__fact">
          {selected && <p className="fact-card__kind">{kindName(fact.current.kind, 1)}</p>}
          <h4 className="fact-card__value" id={titleId}>
            <button ref={select} type="button" className="fact-card__select" aria-pressed={selected} onClick={onSelect}>
              <FactValue values={fact.current} />
            </button>
          </h4>
          {concern && (
            <StatusLabel tone="caution" icon={MessageCircleWarning}>
              Patient concern
            </StatusLabel>
          )}
        </div>
      </div>
      {selected && (
        <div className="fact-card__detail">
          {concern && (
            <p className="fact-card__concern">
              <MessageCircleWarning className="fact-card__problem-icon" aria-hidden="true" focusable="false" size={16} />
              <span>
                The patient wrote on {formatDate(concern.created_at)}:{' '}
                <span className="fact-card__concern-message">“{concern.message}”</span> Answer it on the
                Documents tab.
              </span>
            </p>
          )}
          {fact.status === 'corrected' && (
            <p className="fact-card__was">
              The AI read: <s>{factText(extracted)}</s>
            </p>
          )}
          {fact.problems.length > 0 && (
            <ul className="fact-card__problems plain-list" aria-label="Why it is Unverified">
              {fact.problems.map((problem) => (
                <li key={problem}>
                  <TriangleAlert className="fact-card__problem-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                  {problem}
                </li>
              ))}
            </ul>
          )}
          {lowConfidence && (
            <p className="fact-card__confidence">
              <TriangleAlert className="fact-card__problem-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              <span>
                Low AI confidence (<span className="num">{extracted.confidence.toFixed(2)}</span>): the model was
                unsure. Check the quote.
              </span>
            </p>
          )}
          {/* The quote, then one muted line: where it is and who stands behind it. */}
          <figure className="fact-card__evidence">
            <blockquote className="fact-card__quote">{extracted.quote}</blockquote>
            <figcaption className={`fact-card__where fact-card__where--${status.tone}`}>
              <StatusIcon className="fact-card__provenance-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              <span>
                {fact.document_filename} · <span className="num">page {extracted.page}</span> · {provenance(fact)}
              </span>
            </figcaption>
          </figure>
          {history && history.length > 0 ? (
            <AuditTrailStrip events={history} />
          ) : (
            fact.review?.note && <p className="fact-card__note">Note: “{fact.review.note}”</p>
          )}
          {children}
        </div>
      )}
    </article>
  )
}
