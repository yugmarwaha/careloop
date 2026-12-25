import { useId } from 'react'
import { FileText, TriangleAlert } from 'lucide-react'
import { portalFileUrl, type Concern, type PortalItem as Item } from '../../api/client'
import { formatDate, patientDocType } from '../../format'
import { ConcernControl } from './ConcernControl'
import { VerificationLabel } from './VerificationLabel'
import { itemDetails } from './words'

export interface PortalItemProps {
  item: Item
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
export function PortalItem({ item, concernDate = null, onConcernSent, level = 3 }: PortalItemProps) {
  const nameId = useId()
  const Heading = level === 3 ? 'h3' : 'h4'
  const details = itemDetails(item)

  return (
    <article className="portal-item" aria-labelledby={nameId}>
      <div className="portal-item__head">
        <div className="portal-item__what">
          <Heading id={nameId} className="portal-item__name">
            {item.name}
          </Heading>
          {details.length > 0 && <p className="portal-item__details">{details.join(' · ')}</p>}
          {item.amount_hidden && (
            <p className="portal-item__hidden">See the original document for the amount</p>
          )}
        </div>
        <VerificationLabel item={item} />
      </div>
      {item.in_open_conflict && (
        <p className="portal-item__conflict">
          <TriangleAlert aria-hidden="true" focusable="false" size={16} />
          Your records do not agree about this. Your clinic is checking it.
        </p>
      )}
      {item.quote !== null && (
        <p className="portal-item__quote">Your document says: '{item.quote}'</p>
      )}
      <div className="portal-item__foot">
        <p className="portal-item__source">
          <FileText aria-hidden="true" focusable="false" size={15} />
          <span>
            From:{' '}
            <a href={portalFileUrl(item.document_id, item.page)} target="_blank" rel="noreferrer">
              {patientDocType(item.doc_type)}, {formatDate(item.document_date)}, page {item.page}
            </a>
          </span>
        </p>
        <ConcernControl
          about={{ fact_id: item.fact_id }}
          label={`Something looks wrong with ${item.name}`}
          open={item.open_concern}
          openedOn={concernDate}
          onSent={onConcernSent}
        />
      </div>
    </article>
  )
}
