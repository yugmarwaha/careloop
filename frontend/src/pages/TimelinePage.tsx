import { useEffect, useState } from 'react'
import { CircleCheck, Hourglass, Pencil } from 'lucide-react'
import { api, errorMessage, type TimelineEntry, type TimelineFact } from '../api/client'
import { CountPill, Notice, StateMessage, Tip } from '../components'
import { factText, KIND_ORDER, kindName } from '../facts'
import { documentTypeName, formatDate } from '../format'
import { usePatientId } from './workspace'
import './TimelinePage.css'

/** The Timeline tab (proposal section 5): what each document established, oldest first,
 * as a vertical timeline. Each entry is a date, a dot on the rail and a card naming the
 * document, with its facts as chips grouped by kind. Only facts a clinician verified or
 * corrected are shown; a document with facts still waiting for review counts them, so
 * nothing is missing without a word.
 *
 * The entries are an `<ol>`: the order is the meaning, and each entry reads on its own
 * (its date, type, file and each kind's facts with who stands behind them). */
export default function TimelinePage() {
  const patientId = usePatientId()
  const [entries, setEntries] = useState<TimelineEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    api.timeline(patientId).then(
      (loaded) => live && setEntries(loaded),
      (caught: unknown) => live && setError(errorMessage(caught)),
    )
    return () => {
      live = false
    }
  }, [patientId])

  if (error) return <Notice tone="error">{error}</Notice>
  return (
    <section className="card card--flush timeline-card" aria-labelledby="timeline-heading">
      <header className="card__header">
        <h2 id="timeline-heading" className="timeline-card__title">
          Timeline
          {entries && entries.length > 0 && (
            <>
              {' '}
              <CountPill count={entries.length} unit={entries.length === 1 ? 'document' : 'documents'} />
            </>
          )}
        </h2>
        <span className="timeline-card__legend">Verified facts · oldest first</span>
      </header>
      {entries === null ? (
        <div className="timeline-card__state">
          <StateMessage variant="loading" label="Loading the timeline" rows={4} />
        </div>
      ) : entries.length === 0 ? (
        <StateMessage variant="empty" art="timeline" title="Nothing on the timeline yet">
          Facts appear here once a clinician approves or corrects them.
        </StateMessage>
      ) : (
        <ol className="timeline">
          {entries.map((entry) => (
            <Entry key={entry.document_id} entry={entry} />
          ))}
        </ol>
      )}
    </section>
  )
}

/** One document: its date in the left column, a dot on the rail, then its card. The
 * `{' '}` between parts are not drawn (the parts are grid and flex items) but keep the
 * words apart for screen readers and for copied text. */
function Entry({ entry }: { entry: TimelineEntry }) {
  const groups = KIND_ORDER.map((kind) => ({
    kind,
    facts: entry.facts.filter((fact) => fact.kind === kind),
  })).filter((group) => group.facts.length > 0)
  const waiting = entry.waiting_count

  return (
    <li className="timeline__entry">
      <div className="timeline__when">
        <time dateTime={entry.date} className="timeline__date">
          {formatDate(entry.date)}
        </time>
        {entry.dated_by === 'upload' && (
          <>
            {' '}
            <span className="timeline__dated-by has-tip">
              upload date
              <span className="visually-hidden">; the document has no date</span>
              <Tip placement="start">The document has no date of its own</Tip>
            </span>
          </>
        )}
      </div>{' '}
      <span className="timeline__dot" aria-hidden="true" />
      <article className="timeline__card">
        <header className="timeline__head">
          <span className="timeline__type">{documentTypeName(entry.doc_type)}</span>{' '}
          <span className="timeline__file">{entry.filename}</span>
          {waiting > 0 && (
            <>
              {' '}
              <span className="timeline__waiting">
                <Hourglass aria-hidden="true" focusable="false" size={14} />
                {waiting === 1 ? '1 fact waiting for review' : `${waiting} facts waiting for review`}
              </span>
            </>
          )}
        </header>
        {groups.length > 0 ? (
          <dl className="timeline__groups">
            {groups.map((group) => (
              <div key={group.kind} className="timeline__group">
                <dt className="timeline__kind">{kindName(group.kind, group.facts.length)}</dt>{' '}
                <dd className="timeline__facts">
                  {group.facts.map((fact) => (
                    <FactChip key={fact.id} fact={fact} />
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="timeline__nothing">Nothing verified yet.</p>
        )}
      </article>
    </li>
  )
}

/** A fact in words, then who stands behind it: Verified (circle-check) or Corrected
 * (pencil), both the human green, since a clinician decided each. */
function FactChip({ fact }: { fact: TimelineFact }) {
  const Icon = fact.corrected ? Pencil : CircleCheck
  return (
    <span className="timeline-fact">
      <span className="timeline-fact__text">{factText(fact.values)}</span>{' '}
      <span className="timeline-fact__status">
        <Icon aria-hidden="true" focusable="false" size={12} strokeWidth={2.25} />
        {fact.corrected ? 'Corrected' : 'Verified'}
      </span>{' '}
    </span>
  )
}
