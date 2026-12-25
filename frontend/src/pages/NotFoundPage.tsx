import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { PageHeading } from '../components'
import './NotFoundPage.css'

/** Any unknown path, and a patient the user cannot see (proposal section 5). One page
 * for both on purpose: saying which would tell a user that a patient they are not
 * assigned to exists. Centred: a picture drawn in code, the title, one sentence and the
 * way back to the start page. */
export default function NotFoundPage() {
  return (
    <div className="not-found">
      <NotFoundArt />
      <p className="not-found__code overline">404</p>
      <PageHeading title="Page not found" />
      <p className="not-found__text">The page does not exist, or you do not have access to this patient.</p>
      <Link to="/" className="button not-found__home">
        <ArrowLeft className="button__icon" aria-hidden="true" focusable="false" size={16} />
        Go to the start page
      </Link>
    </div>
  )
}

/** A record card whose page is missing: a dashed outline where the sheet should be, a
 * search lens over it, and a flat trace under it. Colours come from classes that read
 * the tokens, so it follows the theme. Decorative. */
function NotFoundArt() {
  return (
    <svg className="not-found__art" viewBox="0 0 200 140" aria-hidden="true" focusable="false">
      <ellipse className="nf-halo" cx="100" cy="72" rx="92" ry="62" />
      <g className="nf-grid">
        {[40, 60, 80, 100, 120, 140, 160].map((x) => <path key={`v${x}`} d={`M${x} 24V120`} />)}
        {[40, 56, 72, 88, 104].map((y) => <path key={`h${y}`} d={`M28 ${y}H172`} />)}
      </g>
      <rect className="nf-sheet" x="50" y="30" width="58" height="74" rx="6" />
      <rect className="nf-ink" x="58" y="40" width="26" height="5" rx="2.5" />
      <rect className="nf-line" x="58" y="52" width="40" height="4" rx="2" />
      <rect className="nf-line" x="58" y="61" width="32" height="4" rx="2" />
      <rect className="nf-line" x="58" y="70" width="38" height="4" rx="2" />
      <rect className="nf-missing" x="92" y="42" width="58" height="74" rx="6" />
      <path className="nf-trace" d="M36 122h38l6-10 7 18 6-8h71" />
      <g transform="translate(128 74)">
        <circle className="nf-lens" r="17" />
        <path className="nf-handle" d="M12 12l13 13" />
        <path className="nf-q" d="M-5 -4a5 5 0 1 1 7 4.6c-1.4.6-2 1.4-2 2.9" />
        <circle className="nf-q-dot" cx="0" cy="8.5" r="1.6" />
      </g>
    </svg>
  )
}
