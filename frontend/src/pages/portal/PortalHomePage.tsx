import { useState } from 'react'
import { Link } from 'react-router'
import {
  ArrowRight, CalendarDays, ChevronRight, Files, HeartPulse, IdCard, MailCheck, ShieldCheck, Users,
} from 'lucide-react'
import {
  api,
  portalFileUrl,
  type PortalDocument,
  type PortalOverview,
  type PortalProfile,
  type PortalRecord,
} from '../../api/client'
import { PageHeading } from '../../components'
import { initials } from '../../format'
import { usePreferences } from '../../preferences/context'
import { ClosingNote } from './ClosingNote'
import { PageState } from './PageState'
import { PortalArt } from './PortalArt'
import { PortalDocumentIcon } from './PortalDocumentIcon'
import { useLoaded } from './useLoaded'
import { portalDate, portalType } from './words'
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

export default function PortalHomePage() {
  const { text, language } = usePreferences()
  return (
    <PageState home title={text.navHome} loaded={useLoaded(loadHome)} spanish={language === 'es'}>
      {(data) => <Home {...data} />}
    </PageState>
  )
}

const sections = [
  ['health', HeartPulse],
  ['updates', Files],
  ['team', Users],
] as const

function Home({ me, overview, record, documents }: HomeData) {
  const { text, language } = usePreferences()
  const spanish = language === 'es'
  const home = text.portalHome
  const [selected, select] = useState<(typeof sections)[number][0]>('health')
  return (
    <div className="portal-approved portal-home">
      <PageHeading
        title={home.greeting(me.full_name)}
        documentTitle={text.navHome}
        subtitle={<>
          {me.date_of_birth && (
            <span><CalendarDays size={16} aria-hidden="true" />{home.born} {portalDate(me.date_of_birth, spanish)}</span>
          )}
          <span><IdCard size={16} aria-hidden="true" />{home.mrn} {me.mrn}</span>
        </>}
      />
      <div className="portal-home__tabs" role="group" aria-label={home.sections}>
        {sections.map(([key, Icon]) => (
          <button key={key} type="button" aria-pressed={selected === key} onClick={() => select(key)}>
            <Icon size={18} aria-hidden="true" />{home[key]}
          </button>
        ))}
      </div>
      <div className="portal-home__stack" aria-live="polite">
        {selected === 'health' && (
          <>
            <section className="portal-overview" aria-labelledby="overview-heading">
              <div className="portal-overview__top">
                <div className="portal-overview__body">
                  <h2 id="overview-heading">{home.overview}</h2>
                  {overview?.sentences.length ? (
                    <>
                      <p lang="en">{overview.sentences.join(' ')}</p>
                      <div className="verification">
                        <span className="portal-overview__verified">
                          <ShieldCheck size={18} aria-hidden="true" />{home.verified}
                        </span>
                        <small>{overview.approved_by_name} · {portalDate(overview.approved_at, spanish)}</small>
                      </div>
                    </>
                  ) : <p className="portal-empty">{home.noOverview}</p>}
                </div>
                <PortalArt />
              </div>
              <div className="portal-overview__foot">
                <span>{home.counts(me.counts.verified, me.counts.not_yet_verified)}</span>
                <Link to="/portal/health">{text.navMyHealth}<ArrowRight size={18} aria-hidden="true" /></Link>
              </div>
            </section>
            <section aria-labelledby="allergies-heading">
              <h2 id="allergies-heading">{home.allergies}</h2>
              {record.allergies.length === 0 ? <p className="portal-empty">{home.noAllergies}</p> : (
                <ul>
                  {record.allergies.map((allergy) => (
                    <li key={allergy.fact_id} className="portal-allergy">
                      <strong>{allergy.name}{allergy.reaction && <span className="muted"> · {allergy.reaction}</span>}</strong>
                      <VerificationLabel item={allergy} spanish={spanish} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
        {selected === 'updates' && (
          <>
            <WhatsNew documents={documents} />
            <Link className="portal-home__mail" to="/portal/messages">
              <MailCheck size={23} aria-hidden="true" />
              <span>
                <strong>{text.navMessages}</strong>
                <small>{home.replies(me.answered_concern_count, me.open_concern_count)}</small>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          </>
        )}
        {selected === 'team' && (
          <section aria-labelledby="team-heading">
            <h2 id="team-heading">{home.careTeam}</h2>
            {me.care_team.length === 0 ? <p className="portal-empty">{home.noTeam}</p> : (
              <ul>
                {me.care_team.map((member, index) => (
                  <li key={index} className="portal-person">
                    <span aria-hidden="true">{initials(member.name)}</span>
                    <div>
                      <strong>{member.name}</strong><span className="visually-hidden">, </span>
                      <small>{text.roles[member.role]}</small>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
      <ClosingNote spanish={spanish} />
    </div>
  )
}

/** Updates follow upload time, even when the file itself is dated much earlier. */
function WhatsNew({ documents }: { documents: PortalDocument[] }) {
  const { text, language } = usePreferences()
  const spanish = language === 'es'
  const home = text.portalHome
  const since = Date.now() - NEW_FOR_DAYS * 86_400_000
  const newest = [...documents]
    .sort((a, b) => Date.parse(b.added_at) - Date.parse(a.added_at) || b.id - a.id)
    .slice(0, WHATS_NEW)
  return (
    <section className="portal-news" aria-labelledby="news-heading">
      <div className="portal-news__head">
        <h2 id="news-heading">{home.news}</h2>
        <Link to="/portal/documents">{home.allDocuments}<ArrowRight size={18} aria-hidden="true" /></Link>
      </div>
      {newest.length === 0 ? <p className="portal-empty">{text.portalDocuments.empty}</p> : (
        <ul>
          {newest.map((document) => (
            <li key={document.id}>
              <a className="portal-news__file" href={portalFileUrl(document.id)} target="_blank" rel="noreferrer">
                <span className="portal-news__icon"><PortalDocumentIcon type={document.doc_type} size={18} /></span>
                <span className="portal-news__label">
                  <strong>{portalType(document.doc_type, spanish)}</strong>
                  <small>
                    {document.dated_by === 'upload' && text.portalDocuments.upload + ' '}
                    {portalDate(document.document_date, spanish)}
                  </small>
                </span>
                {Date.parse(document.added_at) >= since && <span className="portal-news__new">{home.recent}</span>}
                <ChevronRight size={18} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
