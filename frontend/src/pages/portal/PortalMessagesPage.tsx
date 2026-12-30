import { ArrowUpRight, CircleCheck, Clock3, FileText, HeartPulse, Mail } from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import { api, type Concern } from '../../api/client'
import { portalDate } from './words'
import { usePreferences } from '../../preferences/context'
import { ClosingNote } from './ClosingNote'
import { PageState } from './PageState'
import { useLoaded } from './useLoaded'
import './portal.css'
import './PortalMessagesPage.css'

const loadConcerns = () => api.portal.concerns()

export default function PortalMessagesPage() {
  const { text, language } = usePreferences()
  return (
    <PageState spanish={language === 'es'} title={text.navMessages} loaded={useLoaded(loadConcerns)}>
      {(concerns) => <Threads concerns={concerns} />}
    </PageState>
  )
}

function Threads({ concerns }: { concerns: Concern[] }) {
  const { language, text } = usePreferences()
  const es = language === 'es'
  const answered = concerns.filter((concern) => concern.status === 'answered').length
  const waiting = concerns.length - answered
  return (
    <div className="portal-approved pm">
      <h1>{text.navMessages}</h1>
      <p className="pm-count">
        {es
          ? `${waiting} en espera de la clínica · ${answered} ${answered === 1 ? 'respondido' : 'respondidos'}`
          : `${waiting} waiting for your clinic · ${answered} answered`}
      </p>
      {concerns.length === 0 ? (
        <div className="pm-card pm-empty">
          <Mail aria-hidden="true" />
          <h2>{es ? 'Aún no hay mensajes' : 'No messages yet'}</h2>
          <p>
            {es
              ? 'Aquí verás tus mensajes sobre tu expediente y las respuestas de la clínica.'
              : 'Messages you send about your records and replies from your clinic will appear here.'}
          </p>
        </div>
      ) : (
        <div className="pm-thread">
          {concerns.map((concern) => (
            <Message key={concern.id} concern={concern} />
          ))}
        </div>
      )}
      <div className="pm-guide">
        <div>
          <h2>{es ? '¿Tienes dudas sobre tu expediente?' : 'Have a concern about your record?'}</h2>
          <p>
            {es
              ? `Abre un dato o documento y elige «${text.portalConcern.report}».`
              : `Open an item or document and choose “${text.portalConcern.report}”.`}
          </p>
        </div>
        <div className="pm-links">
          <Link to="/portal/health">
            {text.navMyHealth}
            <ArrowUpRight aria-hidden="true" />
          </Link>
          <Link to="/portal/documents">
            {text.navDocuments}
            <ArrowUpRight aria-hidden="true" />
          </Link>
        </div>
      </div>
      <ClosingNote spanish={es} />
    </div>
  )
}

function Message({ concern }: { concern: Concern }) {
  const titleId = useId()
  const es = usePreferences().language === 'es'
  const answered = concern.status === 'answered'
  const Target = concern.fact_name === null ? FileText : HeartPulse

  return (
    <article className="pm-card" aria-labelledby={titleId}>
      <header className="pm-top">
        <span className="pm-icon">
          <Target aria-hidden="true" />
        </span>
        <h2 id={titleId} dir="auto">
          {concern.fact_name ?? concern.document_filename}
        </h2>
        {answered ? (
          <span className="pm-badge pm-answered">
            <CircleCheck aria-hidden="true" />
            {es ? 'Respondido' : 'Answered'}
          </span>
        ) : (
          <span className="pm-badge">
            <Clock3 aria-hidden="true" />
            {es ? 'En espera de la clínica' : 'Waiting for your clinic'}
          </span>
        )}
      </header>
      <div className="pm-contents">
        <div className="pm-by">
          <strong>{es ? 'Tú' : 'You'}</strong>
          <time dateTime={concern.created_at}>{portalDate(concern.created_at, es)}</time>
        </div>
        <p dir="auto">{concern.message}</p>
        {answered && concern.answer !== null && (
          <div className="pm-response">
            <div className="pm-by">
              <strong dir="auto">{concern.answered_by_name}</strong>
              {concern.answered_at && (
                <time dateTime={concern.answered_at}>{portalDate(concern.answered_at, es)}</time>
              )}
            </div>
            <p dir="auto">{concern.answer}</p>
          </div>
        )}
      </div>
    </article>
  )
}
