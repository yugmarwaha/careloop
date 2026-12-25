import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { api, errorMessage, type PatientDocument } from '../api/client'
import { ConfirmDialog, Field, StatusLabel, Tip } from '../components'
import { formatDate } from '../format'

/** Whether a document shows in the patient's portal (decision raggarwal24/015), in two
 * parts of its Documents row. `PortalHiddenNote` sits under the file name and, for a
 * hidden document, says "Hidden from patient" with who hid it, when and why. The patient
 * never sees the reason. */
export function PortalHiddenNote({ document }: { document: PatientDocument }) {
  if (!document.portal_hidden_at) return null
  return (
    <div className="portal-hidden">
      <StatusLabel tone="caution" icon={EyeOff}>Hidden from patient</StatusLabel>
      <span className="portal-hidden__why">
        By {document.portal_hidden_by_name} on {formatDate(document.portal_hidden_at)}:{' '}
        {document.portal_hidden_reason}
      </span>
    </div>
  )
}

/** `PortalToggle` is the row's quiet eye icon button: **Hide from patient**, which asks
 * for a reason in a dialog first, or **Show to patient** for a hidden one. Its name says
 * the action and the file; the tip says the action. A refused change goes to
 * `onFailed`, so the row shows it where there is room. */
export function PortalToggle({ document, onChanged, onFailed }: {
  document: PatientDocument
  /** The document as the server saved it, and what to announce. */
  onChanged: (document: PatientDocument, announcement: string) => void
  /** Why the server refused to show the document again; null clears it. */
  onFailed: (message: string | null) => void
}) {
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const hidden = document.portal_hidden_at !== null

  async function change(hide: boolean) {
    setBusy(true)
    setRefused(null)
    onFailed(null)
    try {
      const saved = await api.setPortalVisibility(document.id, hide, hide ? reason : undefined)
      setAsking(false)
      setReason('')
      onChanged(saved, hide
        ? `${document.filename} is hidden from the patient.`
        : `${document.filename} is shown to the patient again.`)
    } catch (caught) {
      // In the dialog the reason field shows it; after a Show, the row does.
      if (hide) setRefused(errorMessage(caught))
      else onFailed(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {/* One button whose name flips, so focus stays on it after the dialog closes. */}
      <button
        type="button"
        className={hidden ? 'row-action row-action--on has-tip' : 'row-action has-tip'}
        disabled={busy}
        aria-label={hidden ? `Show ${document.filename} to the patient` : `Hide ${document.filename} from the patient`}
        onClick={() => (hidden ? void change(false) : setAsking(true))}
      >
        {hidden
          ? <EyeOff aria-hidden="true" focusable="false" size={16} />
          : <Eye aria-hidden="true" focusable="false" size={16} />}
        <Tip>{hidden ? 'Show to patient' : 'Hide from patient'}</Tip>
      </button>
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
          <p>The document, its facts and the patient's concerns about it leave their portal at once.</p>
          <Field label="Why" hint="Staff only. The patient never sees it." error={refused ?? undefined} required>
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
    </>
  )
}
