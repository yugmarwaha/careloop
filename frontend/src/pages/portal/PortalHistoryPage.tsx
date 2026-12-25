import { useId, useMemo, useState, type ReactNode } from 'react'
import { api, portalFileUrl, type Concern, type HistoryEntry } from '../../api/client'
import { PageHeading, StateMessage } from '../../components'
import { AddedBy } from './AddedBy'
import { ClosingNote } from './ClosingNote'
import { DocumentStateLabel } from './DocumentStateLabel'
import { PageState } from './PageState'
import { PortalItem } from './PortalItem'
import { useLoaded } from './useLoaded'
import { documentTitle, openConcernDates } from './words'
import './portal.css'

interface HistoryData {
  entries: HistoryEntry[]
  concerns: Concern[]
}

async function loadHistory(): Promise<HistoryData> {
  const [entries, concerns] = await Promise.all([api.portal.history(), api.portal.concerns()])
  return { entries, concerns }
}

/** The patient's History page, at `/portal/history`: their record over time, one entry
 * per document, newest first, each with who added it and every item read from it, with
 * its label and who verified it. */
export default function PortalHistoryPage() {
  return (
    <PageState title="History" loaded={useLoaded(loadHistory)}>
      {(data) => <History {...data} />}
    </PageState>
  )
}

function History({ entries, concerns }: HistoryData) {
  const [status, setStatus] = useState('')
  const concernDates = useMemo(() => openConcernDates(concerns), [concerns])
  return (
    <div className="portal-page">
      <PageHeading title="History" />
      <p className="visually-hidden" role="status">
        {status}
      </p>
      {entries.length === 0 ? (
        <div className="card">
          <StateMessage variant="empty" art="timeline" title="Your clinic has not added any documents yet." />
        </div>
      ) : (
        <ol className="portal-timeline">
          {entries.map((entry) => (
            <li key={entry.document.id} className="portal-timeline__entry">
              <Entry entry={entry}>
                {entry.items.map((item) => (
                  <PortalItem
                    key={item.fact_id}
                    item={item}
                    level={4}
                    concernDate={concernDates.get(item.fact_id) ?? null}
                    onConcernSent={() => setStatus('Sent to your clinic.')}
                  />
                ))}
              </Entry>
            </li>
          ))}
        </ol>
      )}
      <ClosingNote />
    </div>
  )
}

function Entry({ entry, children }: { entry: HistoryEntry; children: ReactNode[] }) {
  const titleId = useId()
  const { document } = entry
  return (
    <section className="card portal-entry" aria-labelledby={titleId}>
      <header className="portal-entry__head">
        <h2 id={titleId} className="portal-entry__title">
          <a href={portalFileUrl(document.id)} target="_blank" rel="noreferrer">
            {documentTitle(document)}
          </a>
        </h2>
        <p className="portal-entry__meta">
          <AddedBy document={document} />
        </p>
      </header>
      {document.state === 'being_read' && (
        <p className="portal-entry__state">
          <DocumentStateLabel state="being_read" />
          <span>Your clinic is still reading this document. What it says will show here.</span>
        </p>
      )}
      {document.state === 'checking' && (
        <p className="portal-entry__state">
          <DocumentStateLabel state="checking" />
        </p>
      )}
      {document.state === 'ready' && children.length === 0 && (
        <p className="portal-entry__state portal-empty">No items were read from it.</p>
      )}
      {children.length > 0 && <div className="portal-entry__items">{children}</div>}
    </section>
  )
}
