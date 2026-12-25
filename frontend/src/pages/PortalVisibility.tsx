import { useState } from 'react'
import { EyeOff, Eye } from 'lucide-react'
import { api, errorMessage, type PatientDocument } from '../api/client'
import { Button, ConfirmDialog, Field, StatusLabel } from '../components'
import { formatDate } from '../format'

/** Whether a document shows in the patient's portal, and the control that changes it
 * (decision raggarwal24/015). A hidden document carries "Hidden from patient" with who
 * hid it, when and why, and **Show to patient**; a shown one has **Hide from patient**,
 * which asks for a reason in a dialog first. The patient never sees the reason. */
export function PortalVisibility({ document, onChanged }: {
  document: PatientDocument
  /** The document as the server saved it, and what to announce. */
  onChanged: (document: PatientDocument, announcement: string) => void
}) {
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function change(hidden: boolean) {
    setBusy(true)
    setRefused(null)
    try {
      const saved = await api.setPortalVisibility(document.id, hidden, hidden ? reason : undefined)
      setAsking(false)
      setReason('')
      onChanged(saved, hidden
        ? `${document.filename} is hidden from the patient.`
        : `${document.filename} is shown to the patient again.`)
    } catch (caught) {
      setRefused(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="portal-visibility">
      {document.portal_hidden_at ? (
        <>
          <StatusLabel tone="caution" icon={EyeOff}>Hidden from patient</StatusLabel>
          <p className="portal-visibility__why small">
            By {document.portal_hidden_by_name} on {formatDate(document.portal_hidden_at)}:{' '}
            <span className="portal-visibility__reason">{document.portal_hidden_reason}</span>
          </p>
          <Button size="small" variant="quiet" icon={Eye} disabled={busy}
            aria-label={`Show ${document.filename} to the patient`} onClick={() => void change(false)}>
            Show to patient
          </Button>
        </>
      ) : (
        <Button size="small" variant="quiet" icon={EyeOff}
          aria-label={`Hide ${document.filename} from the patient`} onClick={() => setAsking(true)}>
          Hide from patient
        </Button>
      )}
      {refused && !asking && <p className="field__error small">{refused}</p>}
      {asking && (
        <ConfirmDialog
          title={`Hide ${document.filename} from the patient?`}
          confirmLabel="Hide from patient"
          onConfirm={() => {
            if (!reason.trim()) {
              setRefused('Write why the patient should not see this document.')
              return
            }
            void change(true)
          }}
          onCancel={() => {
            setAsking(false)
            setRefused(null)
          }}
        >
          <p>
            The document, what was read from it and the patient's concerns about it leave their
            portal at once. You can show it again later.
          </p>
          <Field label="Why" hint="For staff only. The patient never sees it." error={refused ?? undefined} required>
            {(control) => (
              <textarea {...control} rows={2} maxLength={1000} value={reason}
                onChange={(event) => {
                  setReason(event.target.value)
                  setRefused(null)
                }} />
            )}
          </Field>
        </ConfirmDialog>
      )}
    </div>
  )
}
