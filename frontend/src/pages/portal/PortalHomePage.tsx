import { Link } from 'react-router'
import {
  api,
  portalFileUrl,
  type PortalDocument,
  type PortalOverview,
  type PortalProfile,
  type PortalRecord,
} from '../../api/client'
import { Card, PageHeading, StatusLabel } from '../../components'
import { formatDate } from '../../format'
import { useText } from '../../preferences/context'
import { ClosingNote } from './ClosingNote'
import { PageState } from './PageState'
import { useLoaded } from './useLoaded'
import { count, documentTitle } from './words'
import { VerificationLabel } from './VerificationLabel'
import './portal.css'

/** How long a document counts as new on the Home page. */
export const NEW_FOR_DAYS = 14
const WHATS_NEW = 5

interface HomeData {
  me: PortalProfile
  overview: PortalOverview | null
  record: PortalRecord
  documents: PortalDocument[]
}

async function loadHome(): Promise<HomeData> {
  const [me, overview, record, documents] = await Promise.all([
    api.portal.me(), api.portal.overview(), api.portal.record(), api.portal.documents(),
  ])
  return { me, overview, record, documents }
}

/** The patient's Home page, at `/portal` (docs/plans/patient-portal.md, What the
 * patient sees): who they are, the overview their clinician approved, their allergies,
 * how much of the record is verified, the newest documents, and their care team. */
export default function PortalHomePage() {
  return (
    <PageState title="Home" loaded={useLoaded(loadHome)}>
      {(data) => <Home {...data} />}
    </PageState>
  )
}

function Home({ me, overview, record, documents }: HomeData) {
  const born = me.date_of_birth ? `Born ${formatDate(me.date_of_birth)} · ` : ''
  return (
    <div className="portal-page">
      <PageHeading title={me.full_name} documentTitle="Home" subtitle={`${born}MRN ${me.mrn}`} />
      <Card title="Your overview">
        <Overview overview={overview} />
      </Card>
      <Card title="Allergies">
        {record.allergies.length === 0 ? (
          <p>No allergies are listed in the records your clinic has.</p>
        ) : (
          <ul className="portal-list portal-list--compact">
            {record.allergies.map((allergy) => (
              <li key={allergy.fact_id}>
                <p className="portal-compact__name">
                  {allergy.name}
                  {allergy.reaction && <span className="muted"> · {allergy.reaction}</span>}
                </p>
                <VerificationLabel item={allergy} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Your records">
        <p>
          {count(me.counts.verified, 'item', 'items')} verified by your clinician,{' '}
          {me.counts.not_yet_verified.toLocaleString('en-US')} not yet verified.{' '}
          <Link to="/portal/health">See them in My health</Link>
        </p>
        {me.answered_concern_count > 0 && (
          <p>
            <Link to="/portal/messages">
              Your clinic answered {count(me.answered_concern_count, 'message', 'messages')}.
            </Link>
          </p>
        )}
      </Card>
      <Card title="What's new">
        <WhatsNew documents={documents} />
      </Card>
      <Card title="Your care team">
        <CareTeam team={me.care_team} />
      </Card>
      <ClosingNote />
    </div>
  )
}

function Overview({ overview }: { overview: PortalOverview | null }) {
  if (overview === null || overview.sentences.length === 0) {
    return <p>Your clinician has not written an overview of your latest records yet.</p>
  }
  return (
    <>
      <p className="portal-overview">{overview.sentences.join(' ')}</p>
      <div className="verification">
        <StatusLabel tone="human">Verified by clinician</StatusLabel>
        <span className="verification__detail">
          Approved by {overview.approved_by_name} on {formatDate(overview.approved_at)}
        </span>
      </div>
    </>
  )
}

function WhatsNew({ documents }: { documents: PortalDocument[] }) {
  if (documents.length === 0) return <p>Your clinic has not added any documents yet.</p>
  const newest = [...documents]
    .sort((a, b) => b.added_at.localeCompare(a.added_at) || b.id - a.id)
    .slice(0, WHATS_NEW)
  const since = Date.now() - NEW_FOR_DAYS * 24 * 60 * 60 * 1000
  return (
    <ul className="portal-list portal-list--compact">
      {newest.map((document) => (
        <li key={document.id}>
          <p className="portal-compact__name">
            {/* The date is in the link, so two lab reports have two different names. */}
            <a href={portalFileUrl(document.id)} target="_blank" rel="noreferrer">
              {documentTitle(document)}
            </a>{' '}
            {new Date(document.added_at).getTime() >= since && (
              <StatusLabel tone="info" icon={null}>
                New
              </StatusLabel>
            )}
          </p>
        </li>
      ))}
    </ul>
  )
}

function CareTeam({ team }: { team: PortalProfile['care_team'] }) {
  const text = useText()
  if (team.length === 0) return <p>No one at your clinic is assigned to your care yet.</p>
  return (
    <ul className="portal-list portal-list--compact">
      {team.map((member) => (
        <li key={`${member.name}-${member.role}`}>
          {member.name}, <span className="muted">{text.roles[member.role]}</span>
        </li>
      ))}
    </ul>
  )
}
