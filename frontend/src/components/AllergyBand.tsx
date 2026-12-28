import { CircleDashed, LoaderCircle, OctagonAlert, ShieldQuestionMark, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import { documentPageUrl, type ReviewFact } from '../api/client'
import { formatDate } from '../format'
import './AllergyBand.css'

/** What the banner knows about the patient's allergies. */
export type AllergyState =
  | { state: 'loading' }
  | { state: 'unavailable' }
  | { state: 'ready'; allergies: ReviewFact[] }

export interface AllergyBandProps {
  allergies: AllergyState
  /** Where **Review allergies** leads (the Facts tab), or undefined on that tab. */
  reviewHref?: string
  onRetry: () => void
  /** The patient's documents not read yet: Failed, and Queued or Reading. Either can hold
   * an allergy the band cannot show, so the band says it may be incomplete. */
  unreadDocuments?: { failed: number; reading: number }
}

/** "3 documents could not be read and 1 is still being read", or null when every
 * document was read. */
function unreadWords({ failed, reading }: { failed: number; reading: number }): string | null {
  const documents = (count: number) => (count === 1 ? '1 document' : `${count} documents`)
  const isBeingRead = (count: number) => (count === 1 ? 'is still being read' : 'are still being read')
  if (failed > 0 && reading > 0) return `${documents(failed)} could not be read and ${reading} ${isBeingRead(reading)}`
  if (failed > 0) return `${documents(failed)} could not be read`
  if (reading > 0) return `${documents(reading)} ${isBeingRead(reading)}`
  return null
}

/** The allergy band under the patient's name, on every tab, in one of the four states
 * clinical guidance names (NHS CUI PAB-0064, record `ymarwaha/027`), never abbreviated:
 *
 * - **Known allergies**: the red band, octagon icon, each allergen with its reaction or
 *   "reaction not stated". An allergy nobody has reviewed shows too, marked
 *   AI-suggested, because hiding an unreviewed penicillin allergy is the worse failure.
 * - **Allergies not recorded**: no allergy fact on any document read so far. Not "No
 *   known allergies", which only a clinician's record may say; CareLoop has no such fact.
 *   While a document failed or is still being read, this and the known list both say
 *   they may be incomplete, since that document can hold an allergy.
 * - **Allergies unavailable**: they could not be loaded, with **Try again**.
 * - Loading: a neutral line, so the band never jumps in from nothing.
 *
 * It is plain text, not a live region: it is on screen from the start and the user
 * reads it, as the brief's "always visible" asks.
 *
 * Each state leads with a pill that says it in words with its own icon (decision
 * ymarwaha/034): a solid red "Allergies" pill and a chip per allergen when known (red is
 * patient risk), an amber pill for "not recorded" and "unavailable" (look before you
 * prescribe), a grey one while loading. The short explanation follows in readable ink.
 * A label's closing full stop is kept for screen readers and hidden on screen, where
 * the pill already ends it. */
export function AllergyBand({
  allergies, reviewHref, onRetry, unreadDocuments = { failed: 0, reading: 0 },
}: AllergyBandProps) {
  const unread = unreadWords(unreadDocuments)
  if (allergies.state === 'loading') {
    return (
      <div className="allergy-band allergy-band--neutral">
        <span className="allergy-band__pill">
          <LoaderCircle className="allergy-band__icon" aria-hidden="true" focusable="false" size={16} />
          <span className="allergy-band__label">Allergies</span>
        </span>
        <span className="allergy-band__meta">Checking the record…</span>
      </div>
    )
  }
  if (allergies.state === 'unavailable') {
    return (
      <div className="allergy-band allergy-band--caution">
        <span className="allergy-band__pill">
          <TriangleAlert className="allergy-band__icon" aria-hidden="true" focusable="false" size={16} />
          <span className="allergy-band__label">Allergies unavailable<Stop /></span>
        </span>
        <span className="allergy-band__meta">They could not be loaded. Check the documents before prescribing.</span>
        <button type="button" className="allergy-band__action" onClick={onRetry}>
          Try again<span className="visually-hidden"> to load allergies</span>
        </button>
      </div>
    )
  }
  const list = allergies.allergies
  if (list.length === 0) {
    return (
      <div className="allergy-band allergy-band--caution">
        <span className="allergy-band__pill">
          <ShieldQuestionMark className="allergy-band__icon" aria-hidden="true" focusable="false" size={16} />
          <span className="allergy-band__label">Allergies not recorded<Stop /></span>
        </span>
        <span className="allergy-band__meta">
          {unread
            ? `No document read so far lists any, but ${unread}, so this may be incomplete.`
            : 'No document read so far lists any.'}
        </span>
      </div>
    )
  }
  const unreviewed = list.filter((fact) => fact.status === 'pending' || fact.status === 'unverified')
  return (
    <div className="allergy-band allergy-band--known">
      <span className="allergy-band__pill">
        <OctagonAlert className="allergy-band__icon" aria-hidden="true" focusable="false" size={16} />
        <span className="allergy-band__label">Allergies</span>
      </span>
      <span className="allergy-band__items">
        {list.map((fact, index) => (
          <span key={fact.id} className="allergy-band__item">
            {/* Read between allergens; the chips' edges separate them on screen. */}
            {index > 0 && <span className="visually-hidden">|</span>}
            <span className="allergy-band__name">{fact.current.name}</span>{' '}
            <span className="allergy-band__reaction">
              {fact.current.reaction ? `(${fact.current.reaction})` : '(reaction not stated)'}
            </span>
            {(fact.status === 'pending' || fact.status === 'unverified') && (
              <CircleDashed className="allergy-band__ai" aria-label="AI-suggested" role="img" size={14} />
            )}
          </span>
        ))}
      </span>
      {unreviewed.length > 0 && (
        <span className="allergy-band__meta">
          {unreviewed.length === list.length ? 'AI-suggested' : `${unreviewed.length} AI-suggested`} from{' '}
          {unreviewed[0].document_filename}
          {unreviewed[0].extracted.fact_date && `, ${formatDate(unreviewed[0].extracted.fact_date)}`}; not yet verified.
        </span>
      )}
      {new Set(list.map(fact => `${fact.document_id}:${fact.extracted.page}`)).size > 1 && (
        <details className="allergy-sources">
          <summary>Compare sources</summary>
          {list.map(fact => (
            <div key={fact.id}>
              <strong>{fact.current.name} · {fact.status}</strong>
              <p>{fact.extracted.quote}</p>
              <a href={documentPageUrl(fact.document_id, fact.extracted.page)} target="_blank" rel="noreferrer">
                {fact.document_filename} · p. {fact.extracted.page}
              </a>
            </div>
          ))}
        </details>
      )}
      {unread && <span className="allergy-band__meta">{`${unread}, so this may be incomplete.`}</span>}
      {reviewHref && unreviewed.length > 0 && (
        <Link className="allergy-band__action" to={reviewHref}>
          Review allergies
        </Link>
      )}
    </div>
  )
}

/** A label's closing full stop: read as the end of a sentence, hidden on screen. */
function Stop() {
  return <span className="visually-hidden">.</span>
}
