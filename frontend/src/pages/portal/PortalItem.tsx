import { messagesFor } from '../../preferences/messages'
import { useId } from 'react'
import { FileText, TriangleAlert } from 'lucide-react'
import { portalFileUrl, type Concern, type PortalItem as Item } from '../../api/client'
import { ConcernControl } from './ConcernControl'
import { VerificationLabel } from './VerificationLabel'
import { itemDetails, portalDate, portalType } from './words'

export interface PortalItemProps {
  item: Item
  spanish?: boolean
  /** When the patient told the clinic about it, if they did and it is known. */
  concernDate?: string | null
  /** After a concern is saved: the page announces it in its status region. */
  onConcernSent: (concern: Concern) => void
  /** The name's heading level: 3 in a section, 4 inside a test's group or a document. */
  level?: 3 | 4
}

/** One fact on the patient's record (decision raggarwal24/015): its name as the record
 * gives it, its details in plain words, its label, where it came from with a link to
 * that page of the original, the document's own words, and **Something looks wrong**.
 * Every string is rendered as text, never as HTML (decision raggarwal24/011). */
export function PortalItem({ item, concernDate = null, onConcernSent, level = 3, spanish = false }: PortalItemProps) {
  const { portalRecord: words, portalDocuments } = messagesFor(spanish ? 'es' : 'en')
  const nameId = useId()
  const Heading = level === 3 ? 'h3' : 'h4'
  const details = itemDetails(item, spanish)
  const subject = item.kind === 'lab_result'
    ? `${item.name} · ${portalDate(item.date ?? item.document_date, spanish)}`
    : item.name

  return (
    <article className="portal-item" aria-labelledby={nameId}>
      <div className="portal-item__head">
        <div className="portal-item__what">
          <Heading id={nameId} className="portal-item__name">
            {item.name}
          </Heading>
          {details.length > 0 && <p className="portal-item__details">{details.join(' · ')}</p>}
          {item.amount_hidden && (
            <p className="portal-item__hidden">
              {words.hidden}
            </p>
          )}
        </div>
        <VerificationLabel item={item} spanish={spanish} />
      </div>
      {item.in_open_conflict && (
        <p className="portal-item__conflict">
          <TriangleAlert aria-hidden="true" focusable="false" size={16} />
          {words.conflict}
        </p>
      )}
      {!item.amount_hidden && item.quote !== null && (
        <p className="portal-item__quote">{words.quote} '{item.quote}'</p>
      )}
      <div className="portal-item__foot">
        <p className="portal-item__source">
          <FileText aria-hidden="true" focusable="false" size={15} />
          <span>
            {words.source}{' '}
            <a href={portalFileUrl(item.document_id, item.page)} target="_blank" rel="noreferrer">
              {portalType(item.doc_type, spanish)}, {portalDate(item.document_date, spanish)}, {words.page} {item.page}
            </a>
          </span>
        </p>
        <ConcernControl
          about={{ fact_id: item.fact_id }}
          targetName={subject}
          spanish={spanish}
          label={portalDocuments.report(subject)}
          open={item.open_concern || concernDate !== null}
          openedOn={concernDate}
          onSent={onConcernSent}
        />
      </div>
    </article>
  )
}
