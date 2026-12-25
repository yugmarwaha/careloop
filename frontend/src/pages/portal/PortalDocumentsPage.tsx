import { useId, useState } from 'react'
import { api, portalFileUrl, type PortalDocument } from '../../api/client'
import { Card, PageHeading } from '../../components'
import { AddedBy } from './AddedBy'
import { ClosingNote } from './ClosingNote'
import { ConcernControl } from './ConcernControl'
import { DocumentStateLabel } from './DocumentStateLabel'
import { PageState } from './PageState'
import { useLoaded } from './useLoaded'
import { documentTitle } from './words'
import './portal.css'

const loadDocuments = () => api.portal.documents()

/** The patient's Documents page, at `/portal/documents`: every document staff have not
 * hidden, newest first, each with who added it, its state, how many of its items are
 * verified, the original file, and **Something looks wrong**, which starts with "This
 * is not my document." (the first sign of a document filed under the wrong patient). */
export default function PortalDocumentsPage() {
  return (
    <PageState title="Documents" loaded={useLoaded(loadDocuments)}>
      {(documents) => <Documents documents={documents} />}
    </PageState>
  )
}

function Documents({ documents }: { documents: PortalDocument[] }) {
  const [status, setStatus] = useState('')
  return (
    <div className="portal-page">
      <PageHeading title="Documents" />
      <p className="visually-hidden" role="status">
        {status}
      </p>
      <Card>
        {documents.length === 0 ? (
          <p>Your clinic has not added any documents yet.</p>
        ) : (
          <ul className="portal-list">
            {documents.map((document) => (
              <li key={document.id}>
                <DocumentRow document={document} onSent={() => setStatus('Sent to your clinic.')} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <ClosingNote />
    </div>
  )
}

function DocumentRow({ document, onSent }: { document: PortalDocument; onSent: () => void }) {
  const titleId = useId()
  const title = documentTitle(document)
  return (
    <article className="portal-document" aria-labelledby={titleId}>
      <h2 id={titleId} className="portal-document__title">
        {title}
      </h2>
      <p className="portal-document__file">
        <a href={portalFileUrl(document.id)} target="_blank" rel="noreferrer">
          {document.filename}
        </a>
      </p>
      <AddedBy document={document} />
      <p className="portal-document__state">
        <DocumentStateLabel state={document.state} />
        {document.state === 'ready' && (
          <span className="muted">
            {' '}
            {document.item_count === 0
              ? 'No items were read from it.'
              : `${document.verified_count} of ${document.item_count} items verified`}
          </span>
        )}
      </p>
      <ConcernControl
        about={{ document_id: document.id }}
        label={`Something looks wrong with ${title}`}
        open={document.open_concern}
        suggestion="This is not my document."
        onSent={onSent}
      />
    </article>
  )
}
