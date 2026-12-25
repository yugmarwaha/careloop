import { useEffect, useState } from 'react'
import { Pencil } from 'lucide-react'
import { api, errorMessage, type TimelineEntry, type TimelineFact } from '../api/client'
import { Card, Notice, StateMessage, StatusLabel } from '../components'
import { factText, KIND_ORDER, kindName } from '../facts'
import { documentTypeName, formatDate } from '../format'
import { usePatientId } from './workspace'
import './TimelinePage.css'

/** The Timeline tab (proposal section 5): what each document established, oldest
 * first, as one dense table of date, type, document and facts. Only facts a clinician
 * verified or corrected are shown; a document with facts still waiting for review says
 * how many, so nothing is missing without a word.
 *
 * The rows are an `<ol>` laid out as a table, not a `<table>`: the order is the
 * meaning, and each entry reads on its own (its date, type, file and "Diagnoses: …"
 * name themselves), so the column labels above it are for the eye only. */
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
  if (entries === null) return <StateMessage variant="loading" label="Loading the timeline" />
  if (entries.length === 0) {
    return (
      <Card>
        <StateMessage variant="empty" title="Nothing on the timeline yet">
          Facts appear here once a clinician approves or corrects them.
        </StateMessage>
      </Card>
    )
  }
  return (
    <div className="timeline-page">
      <div className="timeline-table">
        <div className="timeline-table__head" aria-hidden="true">
          <span>Date</span>
          <span>Type</span>
          <span>Document</span>
          <span>Verified and corrected facts</span>
        </div>
        <ol className="timeline">
          {entries.map((entry) => (
            <Entry key={entry.document_id} entry={entry} />
          ))}
        </ol>
      </div>
      <p className="timeline-page__note small muted">
        Shows verified and corrected facts, oldest first. Facts waiting for review are counted, not
        shown.
      </p>
    </div>
  )
}

/** One document's row. The `{' '}` between cells are not drawn (the cells are grid
 * items) but keep the words apart for screen readers and for a copied row. */
function Entry({ entry }: { entry: TimelineEntry }) {
  const groups = KIND_ORDER.map((kind) => ({
    kind,
    facts: entry.facts.filter((fact) => fact.kind === kind),
  })).filter((group) => group.facts.length > 0)
  const waiting = entry.waiting_count

  return (
    <li className="timeline__entry">
      <span className="timeline__cell timeline__when">
        <time dateTime={entry.date} className="timeline__date num">
          {formatDate(entry.date)}
        </time>
        {entry.dated_by === 'upload' && (
          <span className="timeline__dated-by small muted"> (uploaded; the document has no date)</span>
        )}
      </span>{' '}
      <span className="timeline__cell">{documentTypeName(entry.doc_type)}</span>{' '}
      <span className="timeline__cell timeline__file">{entry.filename}</span>{' '}
      <span className="timeline__cell timeline__facts-cell">
        {groups.map((group) => (
          <span key={group.kind} className="timeline__facts">
            <span className="timeline__kind">{kindName(group.kind, group.facts.length)}:</span>{' '}
            <span>
              {group.facts.map((fact, index) => (
                <span key={fact.id}>
                  {index > 0 && <span className="timeline__sep"> · </span>}
                  <FactWords fact={fact} />
                </span>
              ))}
            </span>
          </span>
        ))}
        {waiting > 0 && (
          <span className="timeline__waiting">
            {' '}
            <StatusLabel tone="caution">
              {waiting === 1 ? '1 fact waiting for review' : `${waiting} facts waiting for review`}
            </StatusLabel>
          </span>
        )}
      </span>
    </li>
  )
}

/** A fact in words, then who stands behind it: Verified (circle-check) or Corrected
 * (pencil), both the human green, since a clinician decided each. */
function FactWords({ fact }: { fact: TimelineFact }) {
  return (
    <>
      <span className="num">{factText(fact.values)}</span>{' '}
      {fact.corrected ? (
        <StatusLabel tone="human" icon={Pencil}>Corrected</StatusLabel>
      ) : (
        <StatusLabel tone="human">Verified</StatusLabel>
      )}
    </>
  )
}
