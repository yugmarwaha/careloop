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
  /** Name the file on the row. Off when the list already shows one document's facts. */
  showFile?: boolean
  onSelect: () => void
  /** Changes to a new non-zero number when the fact's select button should take focus,
   * such as after a decision moved the review on to this fact. */
  focusRequest?: number
  /** The patient's open concern about this fact, from their portal: a "Patient concern"
   * label on the row, and its message in the open panel. Answered on the Documents tab. */
  concern?: Concern | null
}

/** Compact row in the grouped list, with the full provenance available on focus. */
export function FactCard({
  fact,
  selected,
  showFile = true,
  onSelect,
  focusRequest = 0,
  concern = null,
}: FactCardProps) {
  const titleId = useId()
  const select = useRef<HTMLButtonElement>(null)
  const status = factStatusLabel(fact)
  const StatusIcon = status.icon
  const { extracted } = fact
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
          <h4 className="fact-card__value" id={titleId}>
            <button ref={select} type="button" className="fact-card__select" aria-pressed={selected} onClick={onSelect}>
              <FactValue values={fact.current} />
            </button>
          </h4>
          <span className="fact-card__file">{showFile ? `${fact.document_filename} · p.${extracted.page}` : `Page ${extracted.page}`}</span>
        </div>
        {concern && (
          <span className="fact-card__flag">
            <StatusLabel tone="caution" icon={MessageCircleWarning}>
              Patient concern
            </StatusLabel>
          </span>
        )}
        <span className={`fact-card__label fact-card__status--${status.tone}`} aria-hidden="true">
          {status.words}
        </span>
      </div>
    </article>
  )
}

interface FactInspectorProps extends Pick<FactCardProps, 'fact' | 'concern' | 'showFile'> {
  /** This fact's audit events, newest first. With any, the open panel shows them in an
   * `AuditTrailStrip` (which carries the note); without, the review's note. */
  history?: AuditEvent[]
  /** Inside the open panel, after the evidence: an open decision form. Shown only while
   * the fact is selected. */
  children?: ReactNode
  /** The open panel's footer band, full width under the evidence: the review bar, or
   * the line that says who decides. Shown only while the fact is selected. */
  footer?: ReactNode
}

/** Only the selected fact owns a decision form. Its evidence and audit trail
 * stay visible while the clinician writes a correction. */
export function FactInspector({ fact, showFile = true, history, concern, children, footer }: FactInspectorProps) {
  const { extracted } = fact
  const lowConfidence = extracted.confidence < LOW_CONFIDENCE
  const status = factStatusLabel(fact)
  const StatusIcon = status.icon
  const past = history && history.length > 0 ? history : null
  return (
    <section className="fact-card fact-inspector" aria-label="Fact inspector">
      <div className="fact-inspector__body">
        <header>
          <p className="fact-card__kind">{kindName(fact.current.kind, 1)}</p>
          <h3 className="fact-card__value"><FactValue values={fact.current} /></h3>
        </header>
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
            <figcaption className="fact-card__where">
              <span>{showFile ? <>{fact.document_filename} · page </> : 'Page '}<span className="num">{extracted.page}</span></span>
            </figcaption>
          </figure>
          {/* Who stands behind it, on one line for every fact, so the decisions below keep
              their place from one fact to the next. The history says it for a decided one. */}
          {!(fact.review && past) && (
            <p className={`fact-card__standing fact-card__where--${status.tone}`}>
              <StatusIcon className="fact-card__where-icon" aria-hidden="true" focusable="false" size={14} strokeWidth={2} />
              <span>{provenance(fact)}</span>
            </p>
          )}
          {past ? <AuditTrailStrip events={past} />
            : fact.review?.note && <p className="fact-card__note">Note: “{fact.review.note}”</p>}
          {children}
        </div>
      </div>
      {footer && <div className="fact-card__footer">{footer}</div>}
    </section>
  )
}
