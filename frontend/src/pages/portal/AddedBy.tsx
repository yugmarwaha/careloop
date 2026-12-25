import type { PortalDocument } from '../../api/client'
import { useText } from '../../preferences/context'

/** Who added a document: "Added by Nkem Okafor, Nurse". */
export function AddedBy({ document }: { document: PortalDocument }) {
  const text = useText()
  return (
    <p className="portal-document__meta muted">
      Added by {document.added_by_name}, {text.roles[document.added_by_role]}
    </p>
  )
}
