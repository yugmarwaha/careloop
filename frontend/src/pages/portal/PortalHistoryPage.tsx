import { ArrowUpRight, BadgeCheck, Clock3, FileSearch, History, TriangleAlert } from 'lucide-react'
import { api, portalFileUrl, type HistoryEntry, type PortalItem } from '../../api/client'
import { PortalDocumentIcon } from './PortalDocumentIcon'
import { usePreferences } from '../../preferences/context'
import { ClosingNote } from './ClosingNote'
import { PageState } from './PageState'
import { useLoaded } from './useLoaded'
import { itemDetails, portalDate, portalType, documentTitle } from './words'
import './portal.css'
import './PortalHistoryPage.css'

async function loadHistory() {
  const [entries, profile] = await Promise.all([api.portal.history(), api.portal.me()])
  return { entries, name: profile.full_name }
}

export default function PortalHistoryPage() {
  const { language, text } = usePreferences()
  const es = language === 'es'
  return (
    <PageState spanish={es} title={text.navHistory} loaded={useLoaded(loadHistory)}>
      {({ entries, name }) => (
        <div className="portal-approved hx">
          <header className="hx-intro">
            <h1>{text.navHistory}</h1>
            <p>
              {name} · {es ? 'Más recientes primero' : 'Newest first'}
            </p>
          </header>
          {entries.length === 0 ? (
            <section className="hx-card hx-empty">
              <History size={37} aria-hidden="true" />
              <h2>{es ? 'Aún no hay registros' : 'No records yet'}</h2>
              <p>
                {es
                  ? 'Aquí aparecerán los documentos que comparta tu clínica.'
                  : 'Documents your clinic shares will appear here.'}
              </p>
            </section>
          ) : (
            <ol>
              {entries.map((entry) => (
                <Entry key={entry.document.id} entry={entry} />
              ))}
            </ol>
          )}
          <ClosingNote spanish={es} />
        </div>
      )}
    </PageState>
  )
}

function Entry({ entry: { document: doc, items } }: { entry: HistoryEntry }) {
  const { language, text } = usePreferences()
  const es = language === 'es'
  const words = text.portalDocuments
  const type = portalType(doc.doc_type, es)
  const date = portalDate(doc.document_date, es)
  const title = documentTitle(doc, es)
  const original = es ? 'Abrir original' : 'Open original'
  const state = doc.state === 'ready' ? words.verified(0, 0) : words.states[doc.state]
  const StateIcon = doc.state === 'being_read' ? Clock3 : FileSearch

  return (
    <li>
      <div className="hx-date">
        {doc.dated_by === 'upload' && words.upload + ' '}
        <time dateTime={doc.document_date}>{date}</time>
      </div>
      <section className="hx-card" aria-label={title}>
        <div className="hx-title">
          <span className="hx-icon">
            <PortalDocumentIcon type={doc.doc_type} size={20} />
          </span>
          <h2>{type}</h2>
        </div>
        <div className="hx-by">
          <span>
            {words.added} {doc.added_by_name}, {text.roles[doc.added_by_role]}
          </span>
          <a
            href={portalFileUrl(doc.id)}
            target="_blank"
            rel="noreferrer"
            aria-label={`${original} · ${title}`}
          >
            {original}
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
        {(doc.state !== 'ready' || !items.length) && (
          <div className="hx-processing">
            <StateIcon size={18} aria-hidden="true" />
            {state}
          </div>
        )}
        {items.map((item) => (
          <HistoryItem key={item.fact_id} item={item} es={es} />
        ))}
      </section>
    </li>
  )
}

function HistoryItem({ item, es }: { item: PortalItem; es: boolean }) {
  const verified = item.verification === 'verified'
  const Icon = verified ? BadgeCheck : Clock3
  const reviewer = [item.verified_by_name, item.verified_at && portalDate(item.verified_at, es)]
    .filter(Boolean)
    .join(', ')
  const { text } = usePreferences()
  const details = itemDetails(item, es)

  return (
    <article className="hx-entry" aria-label={item.name}>
      <div>
        <strong lang="en">{item.name}</strong>
        {details.length > 0 && <p>{details.join(' · ')}</p>}
        {item.amount_hidden && <p>{text.portalRecord.hidden}</p>}
      </div>
      <div>
        <div className={verified ? 'hx-check' : 'hx-check hx-pending'}>
          <Icon size={16} aria-hidden="true" />
          {verified ? text.portalHome.verified : text.portalHealth.filters.not_yet_verified}
        </div>
        {verified ? (
          <>
            {reviewer && <small>{reviewer}</small>}
            {item.corrected && <small>{text.portalRecord.correction}</small>}
          </>
        ) : (
          <small>
            {es
              ? 'Tu médico aún no ha confirmado este dato.'
              : 'Your clinician has not confirmed this item yet.'}
          </small>
        )}
      </div>
      {item.in_open_conflict && (
        <div className="hx-conflict">
          <TriangleAlert size={16} aria-hidden="true" />
          {text.portalRecord.conflict}
        </div>
      )}
    </article>
  )
}
