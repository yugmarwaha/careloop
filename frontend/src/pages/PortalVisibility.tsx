import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Eye, EyeOff, X } from 'lucide-react'
import { api, errorMessage, type Patient, type PatientDocument } from '../api/client'
import { Button, Field, Tip } from '../components'
import { formatDate } from '../format'
import { usePreferences, useText } from '../preferences/context'
import './PortalVisibility.css'

const REASON_MAX = 1000

export function PortalBadge({ document, id }: { document: PatientDocument; id?: string }) {
  const words = useText().portalVisibility
  const hidden = !!document.portal_hidden_at
  const Icon = hidden ? EyeOff : Eye
  return (
    <span id={id} className={hidden ? 'portal-badge portal-badge--hidden' : 'portal-badge'}>
      <Icon size={16} aria-hidden="true" />
      {hidden ? words.hidden : words.visible}
    </span>
  )
}

function StaffNote({ document }: { document: PatientDocument }) {
  const { text, language } = usePreferences()
  const date = document.portal_hidden_at
  if (!date) return null
  const day = language === 'es'
    ? new Date(date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
    : formatDate(date)
  return (
    <div className="portal-visibility__note">
      <strong>{[text.portalVisibility.staff, document.portal_hidden_by_name, day].filter(Boolean).join(' · ')}</strong>
      <p dir="auto">{document.portal_hidden_reason}</p>
    </div>
  )
}

interface VisibilityProps {
  document: PatientDocument
  patient: Patient | null | undefined
  onChanged: (document: PatientDocument, announcement: string) => void
}

export function PortalVisibility({ document, patient, onChanged }: VisibilityProps) {
  const text = useText()
  const words = text.portalVisibility
  const trigger = useRef<HTMLButtonElement>(null)
  const [confirming, setConfirming] = useState(false)
  const action = document.portal_hidden_at ? words.show : words.hide
  const identified = patient && patient.id === document.patient_id

  function finish() {
    setConfirming(false)
    trigger.current?.focus()
  }

  return (
    <section className="portal-visibility" aria-label={text.patientPortal}>
      <div className="portal-visibility__row">
        <strong>{text.patientPortal}</strong>
        <PortalBadge document={document} />
        <Button ref={trigger} icon={document.portal_hidden_at ? Eye : EyeOff}
          aria-haspopup="dialog" aria-label={`${action} · ${document.filename}`}
          disabled={!identified} onClick={() => setConfirming(true)}>
          {action}
        </Button>
      </div>
      <StaffNote document={document} />
      {confirming && identified && (
        <VisibilityDialog document={document} patient={patient} onChanged={onChanged} onClose={finish} />
      )}
    </section>
  )
}

function VisibilityDialog({ document, patient, onChanged, onClose }: VisibilityProps & {
  patient: Patient
  onClose: () => void
}) {
  const { portalVisibility: words, rounds, cancel } = useText()
  const title = useId()
  const identity = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  // Polling can refresh the file while the dialog is open. Never invert the action
  // that staff are confirming or apply it to a different selection.
  const [target] = useState(document)
  const restoring = !!target.portal_hidden_at
  const changed = target.id !== document.id || target.portal_hidden_at !== document.portal_hidden_at
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)

  useLayoutEffect(() => {
    const modal = dialog.current!
    if (modal.showModal) modal.showModal()
    else modal.setAttribute('open', '') // jsdom
    return () => modal.close?.()
  }, [])

  useLayoutEffect(() => {
    if (!saving) (changed ? cancelButton.current : field.current ?? cancelButton.current)?.focus()
  }, [changed, saving])

  function close() {
    dialog.current?.close?.()
    onClose()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || changed) return
    const trimmed = reason.trim()
    if (!restoring && (!trimmed || trimmed.length > REASON_MAX)) {
      setError(words.invalid)
      field.current?.focus()
      return
    }
    setSaving(true)
    setError(undefined)
    try {
      const saved = await api.setPortalVisibility(target.id, !restoring, restoring ? undefined : trimmed)
      close()
      onChanged(saved, `${saved.filename} · ${saved.portal_hidden_at ? words.removed : words.restored}`)
    } catch (caught) {
      setError(errorMessage(caught))
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className="portal-visibility__dialog" aria-labelledby={title} aria-describedby={identity}
      onCancel={event => { event.preventDefault(); if (!saving) close() }}
      onClick={event => { if (event.target === event.currentTarget && !saving) close() }}>
      <form onSubmit={submit} noValidate>
        <div className="portal-visibility__row">
          <h2 id={title}>{restoring ? words.showTitle : words.hideTitle}</h2>
          <Button variant="quiet" className="has-tip" aria-label={rounds.close} disabled={saving} onClick={close}>
            <X size={16} aria-hidden="true" />
            <Tip>{rounds.close}</Tip>
          </Button>
        </div>
        <div className="portal-visibility__identity" id={identity}>
          <strong dir="auto">{target.filename}</strong>
          <small>{patient.full_name} · {patient.mrn}</small>
        </div>
        <StaffNote document={target} />
        <p>{restoring ? words.restoring : words.hiding}</p>
        <p>{words.audit}</p>
        {changed && !saving ? <p role="alert">{words.changed}</p> : restoring ? (
          error && <p role="alert">{error}</p>
        ) : (
          <Field label={words.reason} hint={`${words.private} · ${reason.trim().length}/${REASON_MAX}`} error={error}>
            {control => (
              <textarea {...control} ref={field} required rows={4} readOnly={saving} maxLength={REASON_MAX}
                value={reason} onChange={event => { setReason(event.target.value); setError(undefined) }} />
            )}
          </Field>
        )}
        <div className="portal-visibility__actions">
          <Button ref={cancelButton} variant="quiet" disabled={saving} onClick={close}>{cancel}</Button>
          <Button type="submit" variant="primary" disabled={saving || changed}>
            {saving ? words.saving : restoring ? words.show : words.hide}
          </Button>
        </div>
      </form>
    </dialog>
  )
}
