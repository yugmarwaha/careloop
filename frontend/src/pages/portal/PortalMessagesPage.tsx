import { useId } from 'react'
import { api, type Concern } from '../../api/client'
import { Card, PageHeading, StatusLabel } from '../../components'
import { formatDate, patientDocType } from '../../format'
import { ClosingNote } from './ClosingNote'
import { PageState } from './PageState'
import { useLoaded } from './useLoaded'
import './portal.css'

const loadConcerns = () => api.portal.concerns()

/** The patient's Messages page, at `/portal/messages`: what they told the clinic with
 * **Something looks wrong**, newest first, and the clinic's answer once there is one. */
export default function PortalMessagesPage() {
  return (
    <PageState title="Messages" loaded={useLoaded(loadConcerns)}>
      {(concerns) => (
        <div className="portal-page">
          <PageHeading title="Messages" />
          {concerns.length === 0 ? (
            <Card>
              <p>
                You have not sent your clinic any messages. Use "Something looks wrong" on an item
                or a document to tell them about it.
              </p>
            </Card>
          ) : (
            <ul className="portal-list portal-messages">
              {concerns.map((concern) => (
                <li key={concern.id}>
                  <Message concern={concern} />
                </li>
              ))}
            </ul>
          )}
          <ClosingNote />
        </div>
      )}
    </PageState>
  )
}

/** What a concern was about: the item's name, or the document. */
function about(concern: Concern): string {
  return concern.fact_name ?? `${patientDocType(concern.doc_type)} (${concern.document_filename})`
}

function Message({ concern }: { concern: Concern }) {
  const titleId = useId()
  const answered = concern.status === 'answered'
  return (
    <article className="card portal-message" aria-labelledby={titleId}>
      <h2 id={titleId} className="portal-document__title">
        About {about(concern)}
      </h2>
      <p className="portal-message__state">
        {answered ? (
          <StatusLabel tone="human">Answered</StatusLabel>
        ) : (
          <StatusLabel tone="info" icon={null}>
            Waiting for your clinic
          </StatusLabel>
        )}
      </p>
      <p className="portal-message__label muted">You wrote on {formatDate(concern.created_at)}:</p>
      <p className="portal-message__text">{concern.message}</p>
      {answered && concern.answer !== null && (
        <>
          <p className="portal-message__label muted">
            {concern.answered_by_name} answered
            {concern.answered_at && ` on ${formatDate(concern.answered_at)}`}:
          </p>
          <p className="portal-message__text portal-message__text--answer">{concern.answer}</p>
        </>
      )}
    </article>
  )
}
