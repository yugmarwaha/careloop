import { useId, useState } from 'react'
import { api, portalFileUrl, type PortalDocument } from '../../api/client'
import { FileText } from 'lucide-react'
import { PageHeading, StateMessage } from '../../components'
import { AddedBy } from './AddedBy'
import { ClosingNote } from './ClosingNote'
import { ConcernControl } from './ConcernControl'
import { DocumentStateLabel } from './DocumentStateLabel'
import { PageState } from './PageState'
import { useLoaded } from './useLoaded'
import { count, documentTitle } from './words'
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
      <PageHeading
        title="Documents"
        subtitle={documents.length > 0 ? count(documents.length, 'document', 'documents') : undefined}
      />
      <p className="visually-hidden" role="status">
        {status}
      </p>
      {documents.length === 0 ? (
        <div className="card">
          <StateMessage variant="empty" art="documents" title="Your clinic has not added any documents yet." />
        </div>
      ) : (
        <ul className="card portal-documents">
          {documents.map((document) => (
            <li key={document.id}>
              <DocumentRow document={document} onSent={() => setStatus('Sent to your clinic.')} />
            </li>
          ))}
        </ul>
      )}
      <ClosingNote />
    </div>
  )
}

function DocumentRow({ document, onSent }: { document: PortalDocument; onSent: () => void }) {
  const titleId = useId()
  const title = documentTitle(document)
  return (
    <article className="portal-document" aria-labelledby={titleId}>
      <span className="portal-document__icon" aria-hidden="true">
        <FileText size={20} strokeWidth={1.75} focusable="false" />
      </span>
      <div className="portal-document__body">
        <div className="portal-document__head">
          <h2 id={titleId} className="portal-document__title">
            {title}
          </h2>
          <p className="portal-document__state">
            <DocumentStateLabel state={document.state} />
            {document.state === 'ready' && (
              <span className="portal-document__verified">
                {' '}
                {document.item_count === 0
                  ? 'No items were read from it.'
                  : `${document.verified_count} of ${document.item_count} items verified`}
              </span>
            )}
          </p>
        </div>
        <p className="portal-document__meta">
          <a href={portalFileUrl(document.id)} target="_blank" rel="noreferrer">
            {document.filename}
          </a>
          <span aria-hidden="true" className="portal-dot">·</span>
          <AddedBy document={document} />
        </p>
        <ConcernControl
          about={{ document_id: document.id }}
          label={`Something looks wrong with ${title}`}
          open={document.open_concern}
          suggestion="This is not my document."
          onSent={onSent}
        />
      </div>
    </article>
  )
}
