import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronRight, FileText, HeartPulse, History, MessageSquare, type LucideIcon } from 'lucide-react'
import {
  api,
  portalFileUrl,
  type PortalDocument,
  type PortalOverview,
  type PortalProfile,
  type PortalRecord,
} from '../../api/client'
import { PageHeading, StatusLabel } from '../../components'
import { formatDate } from '../../format'
import { useText } from '../../preferences/context'
import { ClosingNote } from './ClosingNote'
import { PageState } from './PageState'
import { PortalArt } from './PortalArt'
import { PortalCard } from './PortalCard'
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
 * patient sees): who they are, a way into each part of their record with a one-line
 * summary, the overview their clinician approved, their allergies, the newest
 * documents, and their care team. */
export default function PortalHomePage() {
  return (
    <PageState title="Home" loaded={useLoaded(loadHome)}>
      {(data) => <Home {...data} />}
    </PageState>
  )
}

/** A greeting for the time of day, in the patient's own clock. */
function greeting(now = new Date()): string {
  const hour = now.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function isNew(document: PortalDocument, since: number): boolean {
  return new Date(document.added_at).getTime() >= since
}

function Home({ me, overview, record, documents }: HomeData) {
  const born = me.date_of_birth ? `Born ${formatDate(me.date_of_birth)} · ` : ''
  const since = Date.now() - NEW_FOR_DAYS * 24 * 60 * 60 * 1000
  const newCount = documents.filter((document) => isNew(document, since)).length

  return (
    <div className="portal-page portal-page--home">
      <header className="portal-hero">
        <div className="portal-hero__words">
          <p className="portal-hero__greeting">{greeting()}</p>
          <PageHeading title={me.full_name} documentTitle="Home" subtitle={`${born}MRN ${me.mrn}`} />
        </div>
        <PortalArt className="portal-hero__art" />
      </header>

      <section className="portal-home__records" aria-labelledby="portal-records-title">
        <h2 id="portal-records-title" className="overline">Your records</h2>
        <ul className="portal-tiles">
          <Tile to="/portal/health" icon={HeartPulse} title="My health">
            {count(me.counts.verified, 'item', 'items')} verified by your clinician,{' '}
            {me.counts.not_yet_verified.toLocaleString('en-US')} not yet verified.
          </Tile>
          <Tile to="/portal/documents" icon={FileText} title="Documents">
            {count(documents.length, 'document', 'documents')}
            {newCount > 0 && `, ${newCount.toLocaleString('en-US')} new`}
          </Tile>
          <Tile to="/portal/history" icon={History} title="History">
            Your record over time, document by document.
          </Tile>
          <Tile to="/portal/messages" icon={MessageSquare} title="Messages">
            {me.answered_concern_count > 0
              ? `Your clinic answered ${count(me.answered_concern_count, 'message', 'messages')}.`
              : me.open_concern_count > 0
                ? `${count(me.open_concern_count, 'message', 'messages')} waiting for your clinic.`
                : 'What you told your clinic, and their answers.'}
          </Tile>
        </ul>
      </section>

      <div className="portal-home__grid">
        <div className="portal-home__main">
          <PortalCard title="Your overview">
            <Overview overview={overview} />
          </PortalCard>
          <PortalCard title="What's new">
            <WhatsNew documents={documents} since={since} />
          </PortalCard>
        </div>
        <div className="portal-home__side">
          <PortalCard title="Allergies">
            {record.allergies.length === 0 ? (
              <p className="portal-empty">No allergies are listed in the records your clinic has.</p>
            ) : (
              <ul className="portal-rows">
                {record.allergies.map((allergy) => (
                  <li key={allergy.fact_id} className="portal-allergy">
                    <p className="portal-allergy__name">
                      {allergy.name}
                      {allergy.reaction && <span className="muted"> · {allergy.reaction}</span>}
                    </p>
                    <VerificationLabel item={allergy} />
                  </li>
                ))}
              </ul>
            )}
          </PortalCard>
          <PortalCard title="Your care team">
            <CareTeam team={me.care_team} />
          </PortalCard>
        </div>
      </div>
      <ClosingNote />
    </div>
  )
}

/** A way into one part of the record: the whole tile is the link, named by its title
 * and its one-line summary. */
function Tile({ to, icon: Icon, title, children }: {
  to: string
  icon: LucideIcon
  title: string
  children: ReactNode
}) {
  return (
    <li>
      <Link to={to} className="portal-tile">
        <span className="portal-tile__icon" aria-hidden="true">
          <Icon size={20} strokeWidth={1.75} focusable="false" />
        </span>
        <span className="portal-tile__words">
          <span className="portal-tile__title">{title}</span>{' '}
          <span className="portal-tile__summary">{children}</span>
        </span>
        <ChevronRight className="portal-tile__go" aria-hidden="true" focusable="false" size={18} />
      </Link>
    </li>
  )
}

function Overview({ overview }: { overview: PortalOverview | null }) {
  if (overview === null || overview.sentences.length === 0) {
    return <p className="portal-empty">Your clinician has not written an overview of your latest records yet.</p>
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

function WhatsNew({ documents, since }: { documents: PortalDocument[]; since: number }) {
  if (documents.length === 0) {
    return <p className="portal-empty">Your clinic has not added any documents yet.</p>
  }
  const newest = [...documents]
    .sort((a, b) => b.added_at.localeCompare(a.added_at) || b.id - a.id)
    .slice(0, WHATS_NEW)
  return (
    <ul className="portal-rows">
      {newest.map((document) => (
        <li key={document.id} className="portal-news">
          <FileText className="portal-news__icon" aria-hidden="true" focusable="false" size={18} />
          {/* The date is in the link, so two lab reports have two different names. */}
          <a href={portalFileUrl(document.id)} target="_blank" rel="noreferrer">
            {documentTitle(document)}
          </a>{' '}
          {isNew(document, since) && (
            <StatusLabel tone="info" icon={null}>
              New
            </StatusLabel>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Initials for a care team member's badge: "Nkem Okafor" is "NO". */
function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function CareTeam({ team }: { team: PortalProfile['care_team'] }) {
  const text = useText()
  if (team.length === 0) {
    return <p className="portal-empty">No one at your clinic is assigned to your care yet.</p>
  }
  return (
    <ul className="portal-rows">
      {team.map((member) => (
        <li key={`${member.name}-${member.role}`} className="portal-person">
          <span className="portal-person__badge" aria-hidden="true">
            {initials(member.name)}
          </span>
          <span className="portal-person__words">
            <span className="portal-person__name">{member.name}</span>
            <span className="visually-hidden">, </span>
            <span className="portal-person__role">{text.roles[member.role]}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
