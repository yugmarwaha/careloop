import { messagesFor } from '../../preferences/messages'
import { Info } from 'lucide-react'

/** The note that ends every portal page. Fixed words, never the model's (decision
 * raggarwal24/015). */
export function ClosingNote({ spanish = false }: { spanish?: boolean }) {
  const words = messagesFor(spanish ? 'es' : 'en').portalRecord
  return (
    <aside className="portal-note" aria-label={words.about}>
      <Info aria-hidden="true" focusable="false" size={16} />
      <p>{words.disclaimer}</p>
    </aside>
  )
}
