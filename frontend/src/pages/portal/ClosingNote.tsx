import { Info } from 'lucide-react'

/** The note that ends every portal page. Fixed words, never the model's (decision
 * raggarwal24/015). */
export function ClosingNote() {
  return (
    <aside className="portal-note" aria-label="About this page">
      <Info aria-hidden="true" focusable="false" size={16} />
      <p>
        This page shows what your records say. It is not medical advice. Do not change or stop a
        medicine without talking to your clinician. If something here looks wrong, tell your clinic
        with "Something looks wrong".
      </p>
    </aside>
  )
}
