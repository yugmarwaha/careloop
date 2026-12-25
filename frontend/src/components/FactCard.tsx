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
  /** The fact under review: its row opens into a raised panel, and its quote is the one
   * the source viewer fills. */
  selected: boolean
  onSelect: () => void
  /** Changes to a new non-zero number when the fact's select button should take focus,
   * such as after a decision moved the review on to this fact. */
  focusRequest?: number
  /** This fact's audit events, newest first. With any, the open panel shows them in an
   * `AuditTrailStrip` (which carries the note); without, the review's note. */
  history?: AuditEvent[]
  /** Inside the open panel, after the evidence: an open decision form. Shown only while
   * the fact is selected. */
  children?: ReactNode
  /** The open panel's footer band, full width under the evidence: the review bar, or
   * the line that says who decides. Shown only while the fact is selected. */
  footer?: ReactNode
  /** The patient's open concern about this fact, from their portal: a "Patient concern"
   * label on the row, and its message in the open panel. Answered on the Documents tab. */
  concern?: Concern | null
}

/** One fact for review, as a 44 px row of the Facts tab's list (proposal section 5,
 * Facts tab; decision ymarwaha/034): a status icon, the value, which gets the width,
 * and the page it came from. The icon's words, who decided and when, and the source are
 * its naming `Tip` ("Verified by P. Nair · 28 Nov 2026 · Source: file, page 2"), shown
 * on hover and keyboard focus and read with the row.
 *
 * The selected fact opens into a raised panel: the kind as an overline over a 20 px
 * value, then, in the value's column, the patient's concern, the AI's reading struck
 * through on a corrected fact, why it is Unverified, its confidence only when low, the
 * quote with one muted source line under it, its history, and `children`; `footer`
 * closes the panel as a full-width band.
 *
 * Each fact stays an `<article>` named by its value, which screen-reader users move
 * between and tests find by role. The value is the select button (`aria-pressed`), the
 * row's one tab stop; its cover makes the whole row clickable. Every string came from
 * the model or a person, and is rendered as text. */
export function FactCard({
  fact,
  selected,
  onSelect,
  focusRequest = 0,
  history,
  children,
  footer,
  concern = null,
}: FactCardProps) {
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
          <StatusIcon className="fact-card__status-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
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
        </div>
        {concern && (
          <span className="fact-card__flag">
            <StatusLabel tone="caution" icon={MessageCircleWarning}>
              Patient concern
            </StatusLabel>
          </span>
        )}
        {/* The tip already names the page; this is its glance-able copy. */}
        <span className="fact-card__page num" aria-hidden="true">
          p.{extracted.page}
        </span>
      </div>
      {selected && (
        <div className="fact-card__detail">
          {concern && (
            <p className="fact-card__alert fact-card__alert--caution">
              <MessageCircleWarning className="fact-card__alert-icon" aria-hidden="true" focusable="false" size={16} />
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
            <ul className="fact-card__alert fact-card__alert--caution fact-card__problems plain-list" aria-label="Why it is Unverified">
              {fact.problems.map((problem) => (
                <li key={problem}>
                  <TriangleAlert className="fact-card__alert-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                  {problem}
                </li>
              ))}
            </ul>
          )}
          {lowConfidence && (
            <p className="fact-card__alert fact-card__alert--caution">
              <TriangleAlert className="fact-card__alert-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              <span>
                Low AI confidence (<span className="num">{extracted.confidence.toFixed(2)}</span>). Check the quote.
              </span>
            </p>
          )}
          {/* The quote, then one muted line: where it is and who stands behind it. */}
          <figure className="fact-card__evidence">
            <blockquote className="fact-card__quote">{extracted.quote}</blockquote>
            <figcaption className={`fact-card__where fact-card__where--${status.tone}`}>
              <StatusIcon className="fact-card__where-icon" aria-hidden="true" focusable="false" size={14} strokeWidth={2} />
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
      {selected && footer && <div className="fact-card__footer">{footer}</div>}
    </article>
  )
}
