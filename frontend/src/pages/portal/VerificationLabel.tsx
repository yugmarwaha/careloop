import type { PortalItem } from '../../api/client'
import { StatusLabel } from '../../components'
import { formatDate } from '../../format'

/** The label every portal item carries (decision raggarwal24/015). Each has its own
 * colour and glyph (a solid check for a clinician's, a dashed circle for the
 * computer's), and the words say it all, so colour is never the only sign. */
export function VerificationLabel({ item }: { item: PortalItem }) {
  if (item.verification === 'verified') {
    const who = [item.verified_by_name, item.verified_at && formatDate(item.verified_at)]
      .filter(Boolean)
      .join(', ')
    return (
      <div className="verification">
        <StatusLabel tone="human">Verified by clinician</StatusLabel>
        {who && <span className="verification__detail">{who}</span>}
        {item.corrected && (
          <p className="verification__note">Your clinician corrected what the computer read.</p>
        )}
      </div>
    )
  }
  return (
    <div className="verification">
      <StatusLabel tone="ai">Not yet verified</StatusLabel>
      <p className="verification__note">
        Read from your document by computer. Your clinician has not checked it yet.
      </p>
    </div>
  )
}
