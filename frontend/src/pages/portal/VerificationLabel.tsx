import { messagesFor } from '../../preferences/messages'
import type { PortalItem } from '../../api/client'
import { StatusLabel } from '../../components'
import { portalDate } from './words'

/** The label every portal item carries (decision raggarwal24/015). Each has its own
 * colour and glyph (a solid check for a clinician's, a dashed circle for the
 * computer's), and the words say it all, so colour is never the only sign. */
export function VerificationLabel({ item, spanish = false }: { item: PortalItem; spanish?: boolean }) {
  const text = messagesFor(spanish ? 'es' : 'en')
  if (item.verification === 'verified') {
    const who = [item.verified_by_name, item.verified_at && portalDate(item.verified_at, spanish)]
      .filter(Boolean)
      .join(', ')
    return (
      <div className="verification">
        <StatusLabel tone="human">{text.portalHome.verified}</StatusLabel>
        {who && <span className="verification__detail">{who}</span>}
        {item.corrected && (
          <p className="verification__note">
            {text.portalRecord.correction}
          </p>
        )}
      </div>
    )
  }
  return (
    <div className="verification">
      <StatusLabel tone="ai">{text.portalHealth.filters.not_yet_verified}</StatusLabel>
      <p className="verification__note">
        {text.portalRecord.pending}
      </p>
    </div>
  )
}
