import { useMemo, useState } from 'react'
import { CircleStop, FlaskConical, HeartPulse, Pill, Printer, ShieldAlert } from 'lucide-react'
import {
  api,
  type Concern,
  type PortalItem as Item,
  type PortalOverview,
  type PortalProfile,
  type PortalRecord,
  type TestResults,
} from '../../api/client'
import { Button, PageHeading } from '../../components'
import { usePreferences } from '../../preferences/context'
import { ClosingNote } from './ClosingNote'
import { PageState } from './PageState'
import { useLoaded } from './useLoaded'
import { amount, openConcernDates, portalDate } from './words'
import { PortalItem } from './PortalItem'
import './portal.css'
import './MyHealthPage.css'

const CATEGORIES = [
  ['medicines', Pill],
  ['stopped_medicines', CircleStop],
  ['allergies', ShieldAlert],
  ['conditions', HeartPulse],
  ['test_results', FlaskConical],
] as const

type Category = typeof CATEGORIES[number][0]
type Filter = 'all' | Item['verification']

interface HealthData {
  me: PortalProfile
  record: PortalRecord
  overview: PortalOverview | null
  concerns: Concern[]
}

async function loadHealth(): Promise<HealthData> {
  const [me, record, overview, concerns] = await Promise.all([
    api.portal.me(), api.portal.record(), api.portal.overview(), api.portal.concerns(),
  ])
  return { me, record, overview, concerns }
}

export default function MyHealthPage() {
  const { language, text } = usePreferences()
  return (
    <PageState title={text.navMyHealth} spanish={language === 'es'} loaded={useLoaded(loadHealth)}>
      {(data) => <Health {...data} />}
    </PageState>
  )
}

function Health({ me, record, overview, concerns }: HealthData) {
  const { language, text } = usePreferences()
  const words = text.portalHealth
  const spanish = language === 'es'
  const [category, setCategory] = useState<Category>('medicines')
  const [filter, setFilter] = useState<Filter>('all')
  const [sent, setSent] = useState<Concern[]>([])
  const dates = useMemo(() => openConcernDates([...concerns, ...sent]), [concerns, sent])
  const matches = (item: Item) => filter === 'all' || item.verification === filter
  const groups = CATEGORIES.map(([id, Icon]) => {
    const all = id === 'test_results' ? record.test_results.flatMap(group => group.results) : record[id]
    const items = all.filter(matches)
    return { id, Icon, items, title: words[id], empty: !all.length }
  })

  function entries(items: Item[], level: 3 | 4 = 3) {
    return (
      <ul className="portal-items">
        {items.map(item => (
          <li key={item.fact_id}>
            <PortalItem
              item={item}
              spanish={spanish}
              level={level}
              concernDate={dates.get(item.fact_id)}
              onConcernSent={concern => setSent(previous => [...previous, concern])}
            />
          </li>
        ))}
      </ul>
    )
  }

  function resultLine(item: Item) {
    const value = item.amount_hidden
      ? words.hidden
      : (amount(item.value, item.value_unit_text) ?? item.value_text ?? words.missing)
    return words.result(value, portalDate(item.date ?? item.document_date, spanish))
  }

  function testGroup(group: TestResults) {
    const results = group.results.filter(matches)
    if (!results.length) return null
    // Preserve the API's newest-first history, even when an older card is verified.
    const ordered = [...results].sort((a, b) => Number(b.verification === 'verified') - Number(a.verification === 'verified'))
    return (
      <li key={group.name}>
        <div className="health-history">
          <h3>{group.name}: </h3>
          {results.map(resultLine).join(', ')}
        </div>
        {entries(ordered, 4)}
      </li>
    )
  }

  return (
    <div className="portal-approved health-record">
      <div className="health-header">
        <PageHeading title={text.navMyHealth} subtitle={words.counts(me.counts.verified, me.counts.not_yet_verified)} />
        <Button icon={Printer} onClick={() => window.print()}>{words.print}</Button>
      </div>
      <fieldset className="health-filter">
        <legend className="visually-hidden">{words.show}</legend>
        {(['all', 'verified', 'not_yet_verified'] as const).map(id => (
          <label key={id}>
            <input type="radio" name="health-filter" value={id} checked={filter === id} onChange={() => setFilter(id)} />
            <span data-label={words.filters[id]}>{words.filters[id]}</span>
          </label>
        ))}
      </fieldset>
      <div role="group" aria-label={words.categories} className="health-categories">
        {groups.map(({ id, Icon, title, items }) => (
          <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>
            <Icon size={17} aria-hidden="true" />
            {title}
            <span>{items.length.toLocaleString(language)}</span>
          </button>
        ))}
      </div>
      <div className="portal-print-only">
        <p>
          {me.full_name}
          {me.date_of_birth && words.birth(portalDate(me.date_of_birth, spanish))}
          {me.mrn && ` · ${me.mrn}`}
        </p>
        <p>{words.printed(portalDate(new Date().toISOString(), spanish))}</p>
        {overview && overview.sentences.length > 0 && (
          <section aria-label={text.portalHome.overview}>
            <p>{overview.sentences.join(' ')}</p>
            <p>{words.approved(overview.approved_by_name, portalDate(overview.approved_at, spanish))}</p>
          </section>
        )}
      </div>
      <p className="visually-hidden" role="status">{sent.length > 0 && text.portalConcern.sent}</p>
      {/* Keep every section mounted for print and to preserve drafts across category changes. */}
      {groups.map(({ id, Icon, items, title, empty }) => (
        <section key={id} className="health-section" aria-labelledby={id} hidden={category !== id}>
          <div className="health-heading">
            <Icon size={19} aria-hidden="true" />
            <h2 id={id}>{title}</h2>
            <span>{items.length.toLocaleString(language)}</span>
          </div>
          {!items.length
            ? <p className="health-empty">{empty ? words.empty(title) : words.filtered(title)}</p>
            : id === 'test_results'
              ? <ul className="health-tests">{record.test_results.map(testGroup)}</ul>
              : entries(items)}
        </section>
      ))}
      <ClosingNote spanish={spanish} />
    </div>
  )
}
