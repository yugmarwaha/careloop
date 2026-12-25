import { useId } from 'react'
import { api, type Concern } from '../../api/client'
import { PageHeading, StateMessage, StatusLabel } from '../../components'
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
            <div className="card">
              <StateMessage variant="empty" art="messages" title="You have not sent your clinic any messages.">
                Use "Something looks wrong" on an item or a document to tell them about it.
              </StateMessage>
            </div>
          ) : (
            <ul className="portal-messages">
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
      <header className="portal-message__head">
        <h2 id={titleId} className="portal-message__title">
          About {about(concern)}
        </h2>
        {answered ? (
          <StatusLabel tone="human">Answered</StatusLabel>
        ) : (
          <StatusLabel tone="info" icon={null}>
            Waiting for your clinic
          </StatusLabel>
        )}
      </header>
      <div className="portal-message__turn">
        <p className="portal-message__label">You wrote on {formatDate(concern.created_at)}:</p>
        <p className="portal-message__text">{concern.message}</p>
      </div>
      {answered && concern.answer !== null && (
        <div className="portal-message__turn portal-message__turn--answer">
          <p className="portal-message__label">
            {concern.answered_by_name} answered
            {concern.answered_at && ` on ${formatDate(concern.answered_at)}`}:
          </p>
          <p className="portal-message__text">{concern.answer}</p>
        </div>
      )}
    </article>
  )
}
