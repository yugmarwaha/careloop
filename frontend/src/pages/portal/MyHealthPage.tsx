import { useMemo, useState, type ReactNode } from 'react'
import { Printer } from 'lucide-react'
import {
  api,
  type Concern,
  type PortalItem as Item,
  type PortalOverview,
  type PortalProfile,
  type PortalRecord,
  type TestResults,
} from '../../api/client'
import { Button, CountPill, PageHeading } from '../../components'
import { formatDate } from '../../format'
import { ClosingNote } from './ClosingNote'
import { PageState } from './PageState'
import { useLoaded } from './useLoaded'
import { amount, openConcernDates } from './words'
import { PortalCard } from './PortalCard'
import { PortalItem } from './PortalItem'
import './portal.css'

/** Which items the page shows: every one, or one label's. */
export type Filter = 'all' | 'verified' | 'not_yet_verified'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'verified', label: 'Verified only' },
  { id: 'not_yet_verified', label: 'Not yet verified' },
]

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

/** The patient's My health page, at `/portal/health`: five sections (medicines,
 * stopped medicines, allergies, health conditions, test results grouped by test and
 * newest first), a filter by label, and **Print**, which prints the overview and the
 * sections with their labels and leaves out the rail and the buttons. */
export default function MyHealthPage() {
  return (
    <PageState title="My health" loaded={useLoaded(loadHealth)}>
      {(data) => <Health {...data} />}
    </PageState>
  )
}

function Health({ me, record, overview, concerns }: HealthData) {
  const [filter, setFilter] = useState<Filter>('all')
  const [status, setStatus] = useState('')
  const concernDates = useMemo(() => openConcernDates(concerns), [concerns])
  const shown = (items: Item[]) => items.filter((item) => filter === 'all' || item.verification === filter)
  const itemProps = (item: Item) => ({
    item,
    concernDate: concernDates.get(item.fact_id) ?? null,
    onConcernSent: () => setStatus('Sent to your clinic.'),
  })
  const section = (title: string, noun: string, items: Item[]) => {
    const visible = shown(items)
    return (
      <PortalCard title={title} aside={<CountPill count={visible.length} unit={noun} />}>
        <Items all={items} shown={visible} noun={noun}>
          {(item) => <PortalItem key={item.fact_id} {...itemProps(item)} />}
        </Items>
      </PortalCard>
    )
  }
  const tests = record.test_results.map((group) => shown(group.results).length).reduce((a, b) => a + b, 0)

  return (
    <div className="portal-page portal-page--health">
      <div className="portal-title-row">
        <PageHeading
          title="My health"
          subtitle={`${me.counts.verified.toLocaleString('en-US')} verified · ${me.counts.not_yet_verified.toLocaleString('en-US')} not yet verified`}
        />
        <div className="portal-toolbar">
          <fieldset className="portal-filter">
            <legend className="visually-hidden">Show</legend>
            {FILTERS.map(({ id, label }) => (
              <label key={id} className="portal-filter__option">
                <input
                  type="radio"
                  name="portal-filter"
                  value={id}
                  checked={filter === id}
                  onChange={() => setFilter(id)}
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
          <Button icon={Printer} onClick={() => window.print()}>
            Print
          </Button>
        </div>
      </div>
      {/* On paper only: whose record, and when it was printed. */}
      <div className="portal-print-only">
        <p className="portal-print__who">
          {me.full_name}
          {me.date_of_birth && `, born ${formatDate(me.date_of_birth)}`}
        </p>
        <p>Printed on {formatDate(new Date().toISOString())}</p>
        {overview && overview.sentences.length > 0 && (
          <section aria-label="Your overview">
            <p>{overview.sentences.join(' ')}</p>
            <p>
              Verified by clinician: approved by {overview.approved_by_name} on{' '}
              {formatDate(overview.approved_at)}
            </p>
          </section>
        )}
      </div>
      {/* On the page from the start, so a change of its text is announced (decision
          raggarwal24/010). */}
      <p className="visually-hidden" role="status">
        {status}
      </p>
      {section('Medicines', 'medicines', record.medicines)}
      {section('Stopped medicines', 'stopped medicines', record.stopped_medicines)}
      {section('Allergies', 'allergies', record.allergies)}
      {section('Health conditions', 'health conditions', record.conditions)}
      <PortalCard title="Test results" aside={<CountPill count={tests} unit="test results" />}>
        <TestGroups groups={record.test_results} shown={shown}>
          {(item) => <PortalItem key={item.fact_id} {...itemProps(item)} level={4} />}
        </TestGroups>
      </PortalCard>
      <ClosingNote />
    </div>
  )
}

/** A section's items, or why there are none: the records list none (never "None"),
 * or the filter hides them all. */
function Items({ all, shown, noun, children }: {
  all: Item[]
  shown: Item[]
  noun: string
  children: (item: Item) => ReactNode
}) {
  if (all.length === 0) return <p className="portal-empty">No {noun} are listed in the records your clinic has.</p>
  if (shown.length === 0) return <p className="portal-empty">No {noun} here match the filter.</p>
  return (
    <ul className="portal-items">
      {shown.map((item) => (
        <li key={item.fact_id}>{children(item)}</li>
      ))}
    </ul>
  )
}

/** One result as the short history reads it: "7.2 % on 2 Oct 2026". */
function resultLine(item: Item): string {
  const value = item.amount_hidden
    ? 'amount on the original'
    : (amount(item.value, item.value_unit_text) ?? item.value_text ?? 'no value')
  return `${value} on ${formatDate(item.date ?? item.document_date)}`
}

/** Test results by test, each a short history ("HbA1c: 7.2 % on 2 Oct 2026, 7.9 % on
 * 3 Jun 2026") and then each result's card. */
function TestGroups({ groups, shown, children }: {
  groups: TestResults[]
  shown: (items: Item[]) => Item[]
  children: (item: Item) => ReactNode
}) {
  if (groups.length === 0) {
    return <p className="portal-empty">No test results are listed in the records your clinic has.</p>
  }
  const visible = groups
    .map((group) => ({ name: group.name, results: shown(group.results) }))
    .filter((group) => group.results.length > 0)
  if (visible.length === 0) return <p className="portal-empty">No test results here match the filter.</p>
  return (
    <ul className="portal-tests">
      {visible.map((group) => (
        <li key={group.name} className="portal-test">
          <div className="portal-test__head">
            <h3 className="portal-test__name">{group.name}</h3>
            {/* The heading already names the test, so the history's own name is for
                screen readers and the printed page's text only. */}
            <p className="portal-test__history">
              <span className="visually-hidden">{group.name}: </span>
              {group.results.map(resultLine).join(', ')}
            </p>
          </div>
          <ul className="portal-items">
            {group.results.map((item) => (
              <li key={item.fact_id}>{children(item)}</li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  )
}
