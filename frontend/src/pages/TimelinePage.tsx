import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { ArrowDownUp, CircleCheck, Pencil } from 'lucide-react'
import { api, documentFileUrl, documentPageUrl, errorMessage, type TimelineEntry } from '../api/client'
import { Button, Notice, StateMessage } from '../components'
import { factText, KIND_ORDER, kindName } from '../facts'
import { documentTypeName, formatDate } from '../format'
import { useChartEvidence, usePatientId } from './workspace'
import './TimelinePage.css'

export default function TimelinePage() {
  const patientId = usePatientId()
  const [entries, setEntries] = useState<TimelineEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, retry] = useState(0)
  const [selected, select] = useState<number>()
  const [descending, reverse] = useState(false)

  useEffect(() => {
    let live = true
    api.timeline(patientId).then(
      (loaded) => live && setEntries(loaded),
      (caught: unknown) => live && setError(errorMessage(caught)),
    )
    return () => { live = false }
  }, [patientId, attempt])

  const rows = descending ? entries?.slice().reverse() : entries
  const current = rows?.find(row => row.document_id === selected) ?? rows?.[0]
  return (
    <section className="timeline-nav" aria-labelledby="timeline-heading">
      <header>
        <h2 id="timeline-heading">Timeline</h2>
        <span>Verified facts {rows && <>· {rows.length} {rows.length === 1 ? 'document' : 'documents'}</>}</span>
        {rows && rows.length > 1 && (
          <Button icon={ArrowDownUp} size="small" onClick={() => { reverse(!descending); select(undefined) }}>
            {descending ? 'Newest first' : 'Oldest first'}
          </Button>
        )}
      </header>
      {error ? (
        <Notice tone="error">{error} <Button onClick={() => { setError(null); retry(attempt + 1) }}>Try again</Button></Notice>
      ) : !rows ? (
        <StateMessage variant="loading" label="Loading the timeline" rows={4} />
      ) : !current ? (
        <StateMessage variant="empty" art="timeline" title="Nothing on the timeline yet">
          Facts appear here once a clinician approves or corrects them.
        </StateMessage>
      ) : (
        <>
          <ol className="timeline-stops" aria-label="Document dates" key={String(descending)}>
            {rows.map(entry => (
              <li key={entry.document_id}>
                <button type="button" aria-pressed={entry === current} onClick={() => select(entry.document_id)}>
                  <time dateTime={entry.date}>{formatDate(entry.date)}</time>
                  {entry.dated_by === 'upload' && <small>Upload date</small>}
                  <span>{documentTypeName(entry.doc_type)}</span>
                  <span className="visually-hidden">{entry.filename}</span>
                </button>
              </li>
            ))}
          </ol>
          <Visit entry={current} />
        </>
      )}
    </section>
  )
}

function Visit({ entry }: { entry: TimelineEntry }) {
  const patientId = usePatientId()
  // The timeline determines membership and corrected values. Only join source
  // quotes from the same document and an accepted fact in the chart.
  const sources = new Map(useChartEvidence()
    .filter(f => f.document_id === entry.document_id && ['approved', 'corrected'].includes(f.status))
    .map(f => [f.id, f.extracted]))
  const waiting = entry.waiting_count
  return (
    <article className="timeline-visit card" aria-label={entry.filename}>
      <header>
        <span>{formatDate(entry.date)} · {entry.dated_by === 'upload' ? 'Upload date' : 'Document date'}</span>
        <h3>{documentTypeName(entry.doc_type)}</h3>
        <a href={documentFileUrl(entry.document_id)} target="_blank" rel="noreferrer">{entry.filename}</a>
        {waiting > 0 && (
          <Link to={`/patients/${patientId}/facts?document=${entry.document_id}`}>
            {waiting} {waiting === 1 ? 'fact' : 'facts'} waiting for review
          </Link>
        )}
      </header>
      {!entry.facts.length ? <p>Nothing verified yet.</p> : (
        <dl>
          {KIND_ORDER.map(kind => {
            const facts = entry.facts.filter(f => f.kind === kind)
            if (!facts.length) return null
            return (
              <div key={kind}>
                <dt>{kindName(kind, facts.length)}</dt>
                <dd>
                  {facts.map(fact => {
                    const source = sources.get(fact.id)
                    const Icon = fact.corrected ? Pencil : CircleCheck
                    return (
                      <div key={fact.id} className="timeline-pair">
                        <div className="timeline-fact">
                          <strong>{factText(fact.values)}</strong>{' '}
                          <span><Icon aria-hidden size={14} />{fact.corrected ? 'Corrected' : 'Verified'}</span>
                        </div>
                        {source?.quote ? (
                          <a href={documentPageUrl(entry.document_id, source.page)} target="_blank" rel="noreferrer">
                            <span>Source · p. {source.page}</span>
                            <mark>{source.quote}</mark>
                          </a>
                        ) : <Link to={`/patients/${patientId}/facts?fact=${fact.id}`}>View fact</Link>}
                      </div>
                    )
                  })}
                </dd>
              </div>
            )
          })}
        </dl>
      )}
    </article>
  )
}
