import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ScrollText, Search, ShieldCheck, ShieldMinus, UserMinus, UserPlus, X } from 'lucide-react'
import { api, errorMessage, type AuditEvent } from '../api/client'
import { Button, Select, StateMessage } from '../components'
import { usePreferences } from '../preferences/context'
import { StillLabel } from './StillLabel'
import './AdminAudit.css'

const PAGE_SIZE = 50
const icons = new Map([
  ['user.assigned', ShieldCheck], ['user.unassigned', ShieldMinus],
  ['user.created', UserPlus], ['user.deactivated', UserMinus], ['patient.created', UserPlus],
])

function normalize(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

export default function AdminAudit() {
  const { text, language } = usePreferences()
  const words = text.adminAudit
  const [events, setEvents] = useState<AuditEvent[]>([])
  const [pending, setPending] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const searchBox = useRef<HTMLInputElement>(null)
  const resultCount = useRef<HTMLSpanElement>(null)
  const moreButton = useRef<HTMLButtonElement>(null)
  const failure = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLTableSectionElement>(null)
  const pageCursor = useRef(0)
  const beforeId = events[events.length - 1]?.id

  useEffect(() => {
    if (!pending) return
    let live = true
    // One extra entry tells us whether there's another page. The cursor is the last displayed id.
    api.recentAudit(PAGE_SIZE + 1, beforeId).then(page => {
      if (!live) return
      setEvents(previous => previous.concat(page.slice(0, PAGE_SIZE)))
      setMore(page.length > PAGE_SIZE)
      setPending(false)
    }, caught => {
      if (!live) return
      setError(errorMessage(caught))
      setPending(false)
    })
    return () => { live = false }
  }, [pending, beforeId])

  const { rows, actions } = useMemo(() => {
    const date = new Intl.DateTimeFormat(language, { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })
    const time = new Intl.DateTimeFormat(language, { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    const labels = new Map(Object.entries(words.actions))
    const actions = new Map<string, string>()
    const rows = events.map(event => {
      const label = labels.get(event.action) ?? event.action
      actions.set(event.action, label)
      const at = new Date(event.created_at)
      const day = date.format(at)
      const clock = time.format(at)
      const patient = [event.patient_name, event.patient_mrn].filter(Boolean).join(' · ')
      const terms = normalize([event.actor_name, event.user_name, patient, label, event.action, day, clock].join(' '))
      return { event, day, clock, patient, label, terms }
    })
    return { rows, actions }
  }, [events, language, words])

  const query = normalize(search)
  const matches = useMemo(
    () => rows.filter(({ event, terms }) => (!filter || event.action === filter) && terms.includes(query)),
    [filter, query, rows],
  )
  // Continue at the first newly loaded match unless the reader moved on while waiting.
  useLayoutEffect(() => {
    if (pending || !pageCursor.current) return
    if (error) {
      // The error took the button's place, so its retry takes the focus.
      if (document.activeElement === document.body) failure.current?.querySelector('button')?.focus({ preventScroll: true })
      return
    }
    const cursor = pageCursor.current
    pageCursor.current = 0
    const focused = document.activeElement
    if (focused !== document.body && focused !== moreButton.current) return
    const first = matches.findIndex(row => row.event.id < cursor)
    const target = first < 0 ? resultCount.current : list.current?.rows[first]
    target?.focus({ preventScroll: true })
  }, [pending, error, matches])

  const headers = [words.time, words.actor, words.action, words.affected, words.patient]
  function clearSearch() {
    setSearch('')
    searchBox.current?.focus()
  }

  return (
    <section className="audit-shell">
      <h1>{words.title}</h1>
      <p>{words.subtitle}</p>
      <div className="audit-controls">
        <div className="audit-find">
          <Search size={17} aria-hidden />
          <input ref={searchBox} value={search} aria-label={words.search} placeholder={words.search}
            onChange={e => setSearch(e.target.value)} />
          {search && <button aria-label={text.clearSearch} onClick={clearSearch}><X size={17} aria-hidden /></button>}
        </div>
        <Select value={filter} aria-label={words.filter} onChange={e => setFilter(e.target.value)}>
          <option value="">{words.all}</option>
          {Array.from(actions, ([code, label]) => <option key={code} value={code}>{label}</option>)}
        </Select>
        <span role="status" ref={resultCount} tabIndex={-1}>
          {events.length > 0 && words.count(matches.length)}
        </span>
      </div>
      {matches.length > 0 ? (
        <div className="audit-card">
          <table aria-label={words.activity}>
            <thead><tr>{headers.map(header => <th scope="col" key={header}>{header}</th>)}</tr></thead>
            <tbody ref={list}>
              {matches.map(({ event, day, clock, patient, label }) => {
                const Icon = icons.get(event.action) ?? ScrollText
                return (
                  <tr key={event.id} tabIndex={-1}>
                    <td data-label={words.time}><time dateTime={event.created_at}>{clock}<small>{day}</small></time></td>
                    <td data-label={words.actor}>{event.actor_name}</td>
                    <td data-label={words.action}>
                      <span className="audit-action"><span><Icon size={17} aria-hidden /></span>{label}</span>
                    </td>
                    <td data-label={words.affected}>{event.user_name || '—'}</td>
                    <td data-label={words.patient}>
                      {patient ? <span>{event.patient_name}<small>{event.patient_mrn}</small></span> : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (events.length > 0 || (!pending && !error)) && (
        <div className="audit-card audit-empty">
          <ScrollText size={33} aria-hidden />
          <h2>{events.length ? words.none : words.empty}</h2>
          {events.length > 0 && <button onClick={() => { setFilter(''); clearSearch() }}>{text.rounds.clear}</button>}
        </div>
      )}
      {error ? (
        <div ref={failure}>
          <StateMessage variant="error" onRetry={() => { setError(''); setPending(true) }}>{error}</StateMessage>
        </div>
      ) : pending && !events.length ? (
        <StateMessage variant="loading" label={words.loading} />
      ) : more && (
        <div className="audit-more">
          <Button ref={moreButton} aria-disabled={pending} onClick={() => {
            if (pending) return
            pageCursor.current = beforeId
            setPending(true)
          }}>
            <StillLabel labels={[words.more, words.loading]}>{pending ? words.loading : words.more}</StillLabel>
          </Button>
          <span>{words.scope}</span>
        </div>
      )}
    </section>
  )
}
