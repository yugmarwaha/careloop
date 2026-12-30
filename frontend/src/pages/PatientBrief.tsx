import { ArrowRight, ArrowUpRight, FileText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api, documentPageUrl, errorMessage, type ReviewFact } from '../api/client'
import { useText } from '../preferences/context'
import type { WorkKind } from '../preferences/messages'

interface Brief {
  reason?: string
  sources: ReviewFact[]
  chronological?: boolean
  query?: string
}

// Only fetch source material for the expanded row.
async function loadBrief(id: number, kind: WorkKind | 'reading'): Promise<Brief> {
  if (kind === 'concerns') {
    const concerns = await api.patientConcerns(id, 'open')
    return { reason: concerns[0]?.message, sources: [] }
  }
  if (kind === 'failed' || kind === 'reading') {
    const docs = await api.documents(id)
    const doc = docs.find(item => kind === 'failed' ? item.status === 'failed' : ['queued','reading'].includes(item.status))
    return {
      reason: doc?.failure_reason || doc?.filename,
      query: doc ? '?document=' + doc.id : undefined,
      sources: [],
    }
  }
  const [docs, issue] = await Promise.all([
    api.documents(id),
    kind === 'conflicts'
      ? api.conflicts(id).then(result => result.conflicts.find(item => item.status === 'open'))
      : api.facts(id).then(list => ({
        reasons: [], facts: list.filter(item => ['pending','unverified'].includes(item.status)),
      })),
  ])
  // Match the chart ledger. Upload order does not establish clinical chronology.
  const dates = new Map(docs.map(doc => [doc.id, doc.document_date]))
  const dateOf = (fact: ReviewFact) => dates.get(fact.document_id) || fact.current.fact_date
  const sources = [...(issue?.facts ?? [])]
    .sort((a, b) => (dateOf(b) ?? '').localeCompare(dateOf(a) ?? ''))
    .slice(0, kind === 'facts' ? 1 : 2)
  return {
    reason: issue?.reasons.join(' ') || sources[0]?.current.name,
    query: kind === 'facts' && sources[0] ? '?fact=' + sources[0].id : undefined,
    chronological: sources.length > 1 && sources.every(dateOf) && new Set(sources.map(dateOf)).size === sources.length,
    sources,
  }
}

export function PatientBrief({ id, kind, label, preview }: {
  id: number; kind: WorkKind | 'reading'; label: string; preview?: string
}) {
  const [brief, setBrief] = useState<Brief>()
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const text = useText()
  const words = text.rounds
  const tab = kind === 'conflicts' || kind === 'facts' ? kind : 'documents'
  useEffect(() => {
    let live = true
    loadBrief(id, kind).then(value => {
      if (live) setBrief(value)
    }, (reason: unknown) => {
      if (live) setError(errorMessage(reason))
    })
    return () => { live = false }
  }, [id, kind, attempt])

  const loading = !brief && !error
  // Only conflicts and facts have an evidence column. Start text-only briefs in
  // their final layout with the bounded list preview while the full reason loads.
  const evidence = kind === 'conflicts' || kind === 'facts'
  const reason = loading && !evidence ? preview : brief?.reason
  return (
    <div className="patient-brief" aria-busy={loading}>
      <div>
        <p>{reason || label}</p>
        <Link to={`/patients/${id}/${tab}${brief?.query ?? ''}`}>{words.review}<ArrowRight size={15} aria-hidden="true" /></Link>
      </div>
      <div>
        {error ? <p>{error} <button onClick={() => { setError(''); retry(attempt + 1) }}>{text.tryAgain}</button></p>
          : loading && evidence ? <div className="brief-loading" /> : brief?.sources.map((source, i) => (
            <a key={source.id} href={documentPageUrl(source.document_id, source.extracted.page)} target="_blank" rel="noreferrer">
              <small>{!brief.chronological ? words.source : i ? words.prior : words.latest}</small>
              <span><FileText size={15} aria-hidden="true" />{source.document_filename} · p. {source.extracted.page}</span>
              <q>{source.extracted.quote}</q>
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          ))}
      </div>
    </div>
  )
}
