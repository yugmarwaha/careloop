import { useState } from 'react'
import { ArrowUpRight, CircleCheck, Clock3, FileSearch } from 'lucide-react'
import { api, portalFileUrl, type PortalDocument } from '../../api/client'
import { PageHeading, StateMessage } from '../../components'
import { usePreferences } from '../../preferences/context'
import { ClosingNote } from './ClosingNote'
import { ConcernControl } from './ConcernControl'
import { PageState } from './PageState'
import { PortalDocumentIcon } from './PortalDocumentIcon'
import { useLoaded } from './useLoaded'
import { documentTitle, portalDate, portalType } from './words'
import './portal.css'

const loadDocuments = () => api.portal.documents()
const stateIcons = { ready: CircleCheck, being_read: Clock3, checking: FileSearch }

export default function PortalDocumentsPage() {
  const { text, language } = usePreferences()
  const spanish = language === 'es'
  const [sent, setSent] = useState(false)
  return (
    <PageState title={text.navDocuments} loaded={useLoaded(loadDocuments)} spanish={spanish}>
      {(documents) => (
        <div className="portal-approved portal-documents">
          <PageHeading title={text.navDocuments} subtitle={documents.length ? text.portalDocuments.instruction : undefined} />
          <p className="visually-hidden" role="status">{sent && text.portalConcern.sent}</p>
          {documents.length === 0 ? (
            <div className="card">
              <StateMessage variant="empty" art="documents" title={text.portalDocuments.empty} />
            </div>
          ) : (
            <div className="portal-documents__grid">
              {documents.map((document) => (
                <DocumentCard key={document.id} document={document} onSent={() => setSent(true)} />
              ))}
            </div>
          )}
          <ClosingNote spanish={spanish} />
        </div>
      )}
    </PageState>
  )
}

function DocumentCard({ document, onSent }: { document: PortalDocument; onSent: () => void }) {
  const { text, language } = usePreferences()
  const spanish = language === 'es'
  const words = text.portalDocuments
  const StateIcon = stateIcons[document.state]
  return (
    <article className="portal-document" aria-label={documentTitle(document, spanish)}>
      <div className={`portal-document__art portal-document__art--${document.doc_type}`} aria-hidden="true">
        <div><PortalDocumentIcon type={document.doc_type} size={30} /><i /><i /><i /></div>
      </div>
      <div className="portal-document__body">
        <small>
          {document.dated_by === 'upload' && words.upload + ' '}
          {portalDate(document.document_date, spanish)}
        </small>
        <h2>{portalType(document.doc_type, spanish)}</h2>
        <a href={portalFileUrl(document.id)} target="_blank" rel="noreferrer">
          {document.filename}<ArrowUpRight size={15} aria-hidden="true" />
        </a>
        <div className="portal-document__by">
          {words.added} {document.added_by_name}, {text.roles[document.added_by_role]}
        </div>
        <span className={`portal-document__state portal-document__state--${document.state}`}>
          <StateIcon size={16} aria-hidden="true" />
          {words.states[document.state]}
        </span>
        {document.state === 'ready' && <small>{words.verified(document.verified_count, document.item_count)}</small>}
      </div>
      <footer>
        <ConcernControl
          about={{ document_id: document.id }}
          targetName={document.filename}
          label={words.report(document.filename)}
          open={document.open_concern}
          suggestion={words.wrongFile}
          onSent={onSent}
          spanish={spanish}
        />
      </footer>
    </article>
  )
}
