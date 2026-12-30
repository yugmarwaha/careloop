import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router'
import {
  api,
  ApiError,
  documentFileUrl,
  errorMessage,
  MAX_UPLOAD_BYTES,
  type DocumentStatus,
  type DocumentType,
  type PatientDocument,
  type PageText,
} from '../api/client'
import { ArrowRight, ChevronRight, CloudUpload, ExternalLink, FileImage, FileText, Search, Upload } from 'lucide-react'
import {
  Button,
  CountPill,
  DocumentPipeline,
  Field,
  Notice,
  StateMessage,
} from '../components'
import { documentTypeName, formatDate } from '../format'
import { revealBelow } from '../reveal'
import { PatientConcernsPanel } from './PatientConcernsPanel'
import { PortalBadge, PortalVisibility } from './PortalVisibility'
import { highlight } from '../evidence'
import { useChartEvidence, type WorkspaceContext } from './workspace'
import './DocumentsPage.css'

/** How often the list reloads while a document is still Queued or Reading. Reading
 * takes 10 to 60 seconds, so 2 seconds shows each change soon without loading the API. */
export const POLL_MS = 2000

const DOCUMENTS_HEADING = 'documents-heading'

/** The files the picker offers; the backend still checks the type from the first bytes. */
const ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg'

export default function DocumentsPage() {
  const { patientId, patient, headingReady = true, reloadPatient } = useOutletContext<WorkspaceContext>()
  const [params, setParams] = useSearchParams()
  const selected = params.get('document')
  const select = useCallback((id: number | null) => {
    setParams(current => {
      const next = new URLSearchParams(current)
      next.delete('upload')
      if (id === null) next.delete('document')
      else next.set('document', String(id))
      return next
    }, { replace: true })
  }, [setParams])
  const [query, search] = useState('')
  const [sort, sortBy] = useState<SortKey>('uploaded')
  const [reversed, reverse] = useState(false)
  const [sending, setSending] = useState(false)
  const [multiple, setMultiple] = useState(false)
  const [uploading, setFormOpen] = useState(false)
  const formOpen = uploading || params.get('upload') === 'true'
  const [documents, setDocuments] = useState<PatientDocument[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Read to screen readers: an upload, a Retry, and a document finishing reading. A
  // failed document outside the active pane also needs its status announced.
  const [announcement, setAnnouncement] = useState('')
  const [portalNotice, setPortalNotice] = useState<{ id: number; hiddenAt: string | null; words: string }>()
  const statuses = useRef(new Map<number, DocumentStatus>())

  // The upload form: whether it is open, the file picked or dropped for it, and the
  // failed document it is a new copy of (null for an ordinary upload).
  const [file, setFile] = useState<File | null>(null)
  const [copyOf, setCopyOf] = useState<PatientDocument | null>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  // Closing the form puts keyboard focus back on the button that opened it. The button is
  // hidden while the form is open, and a form a link opened (`?upload=true`) closes only
  // once the URL changes, so this waits for `formOpen`: a hidden button cannot take focus.
  const focusOnClose = useRef(false)
  useEffect(() => {
    if (formOpen || !focusOnClose.current) return
    focusOnClose.current = false
    openButton.current?.focus()
  }, [formOpen])

  // A poll can finish after a later poll or a visibility change. Apply snapshots in
  // request order without discarding every response when a load takes over two seconds.
  const requests = useRef(0)
  const applied = useRef(0)
  const load = useCallback(
    () => {
      const request = ++requests.current
      return api.documents(patientId).then(
        (list) => {
          if (request < applied.current) return
          applied.current = request
          const finished = list.filter(
            (d) => d.status === 'done' && ['queued', 'reading'].includes(statuses.current.get(d.id) ?? ''),
          )
          if (finished.length > 0) setAnnouncement(finished.map(readText).join(' '))
          const failures = list.filter(d => d.status === 'failed' &&
            ['queued', 'reading'].includes(statuses.current.get(d.id) ?? ''))
          if (failures.length) setAnnouncement(failures.map(d => `${d.filename} could not be read.`).join(' '))
          statuses.current = new Map(list.map((d) => [d.id, d.status]))
          setDocuments(list)
          setError(null)
        },
        (caught: unknown) => {
          if (request >= applied.current) setError(errorMessage(caught))
        },
      )
    },
    [patientId],
  )

  useEffect(() => {
    void load()
  }, [load])

  const moving = documents?.some((d) => d.status === 'queued' || d.status === 'reading') ?? false
  useEffect(() => {
    if (!moving) return
    const timer = window.setInterval(() => void load(), POLL_MS)
    return () => window.clearInterval(timer)
  }, [moving, load])

  // An upload or a Retry changes what the workspace heading counts (Failed, and still
  // reading), so the heading loads again too.
  const replace = useCallback((changed: PatientDocument) => {
    statuses.current.set(changed.id, changed.status)
    setDocuments((list) => [changed, ...(list ?? []).filter((d) => d.id !== changed.id)])
    reloadPatient()
  }, [reloadPatient])

  /** Open the form, for a new copy of `failed` or, with null, an ordinary upload. The
   * form is keyed by the document, so asking for a new copy while it is open starts it
   * over with that document's type and date and puts focus on its file input. */
  function openForm(failed: PatientDocument | null) {
    setMultiple(false)
    setCopyOf(failed)
    setFile(null)
    setFormOpen(true)
  }

  const closeForm = useCallback((returnFocus = true, documentId?: number) => {
    if (documentId !== undefined) select(documentId)
    else if (params.has('upload')) {
      const next = new URLSearchParams(params)
      next.delete('upload')
      setParams(next, { replace: true })
    }
    setMultiple(false)
    setFormOpen(false)
    setFile(null)
    setCopyOf(null)
    focusOnClose.current = returnFocus
  }, [params, setParams, select])

  const uploaded = useCallback(
    (document: PatientDocument) => {
      search('')
      replace(document)
      setAnnouncement(`Uploaded ${document.filename}. It is queued for reading.`)
      closeForm(true, document.id)
    },
    [replace, closeForm],
  )

  const retried = useCallback(
    (document: PatientDocument) => {
      replace(document)
      setAnnouncement(`${document.filename} is queued for reading again.`)
    },
    [replace],
  )

  const portalChanged = useCallback(
    (document: PatientDocument, words: string) => {
      replace(document)
      applied.current = ++requests.current
      setPortalNotice({ id: document.id, hiddenAt: document.portal_hidden_at, words })
    },
    [replace],
  )
  /** A file picked or dropped anywhere: open the form with it. Checks run on Continue. */
  function choose(chosen: File | null) {
    setMultiple(false)
    setFile(chosen)
    setFormOpen(true)
  }

  // Dropping a file anywhere on the card. `depth` counts dragenter minus dragleave, since
  // both also fire as the pointer crosses the card's children; the overlay shows while a
  // file is over the card at all. Drags that carry no file (selected text) are ignored.
  const [dragging, setDragging] = useState(false)
  const depth = useRef(0)
  const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files')
  const dropHandlers = {
    onDragEnter(event: DragEvent) {
      if (!carriesFiles(event)) return
      event.preventDefault()
      if (sending) return
      depth.current += 1
      setDragging(true)
    },
    onDragOver(event: DragEvent) {
      if (!carriesFiles(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave(event: DragEvent) {
      if (!carriesFiles(event)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setDragging(false)
    },
    onDrop(event: DragEvent) {
      if (!carriesFiles(event)) return
      event.preventDefault()
      depth.current = 0
      setDragging(false)
      if (sending) return
      if (event.dataTransfer.files.length > 1) {
        choose(null)
        setMultiple(true)
        return
      }
      const dropped = event.dataTransfer.files[0]
      if (dropped) choose(dropped)
    },
  }

  function tryAgain() {
    setError(null)
    void load()
  }

  const needle = query.trim().toLowerCase()
  const rows = documents?.filter(doc =>
    [doc.filename, typeText(doc), doc.uploaded_by_name].some(value => value.toLowerCase().includes(needle))
  ).sort(COMPARE[sort])
  if ((sort === 'uploaded') !== reversed) rows?.reverse()
  // A deep link identifies a specific source. Never replace a missing source
  // with the first document in this patient's chart.
  const missing = selected !== null && documents !== null && !documents.some(doc => String(doc.id) === selected)
  const current = missing ? undefined : rows?.find(doc => String(doc.id) === selected) ?? rows?.[0]
  const preview = useRef<HTMLElement>(null)
  const library = useRef<HTMLDivElement>(null)
  const unavailable = useRef<HTMLParagraphElement>(null)
  const requestedSource = useRef<number | null>(null)

  if (portalNotice && (formOpen || current?.id !== portalNotice.id || current.portal_hidden_at !== portalNotice.hiddenAt)) {
    setPortalNotice(undefined)
  }

  function openSource(documentId: number) {
    if (!formOpen && !query && selected === String(documentId)) {
      const target = missing ? unavailable.current : preview.current
      target?.focus()
      target?.scrollIntoView?.({ block: 'start' })
      return
    }
    requestedSource.current = documentId
    search('')
    if (formOpen) closeForm(false, documentId)
    else select(documentId)
  }

  // Focus only after the URL and the filtered list both point at the requested source.
  useEffect(() => {
    const id = requestedSource.current
    if (id === null || params.get('document') !== String(id) || formOpen) return
    const target = missing ? unavailable.current : current?.id === id ? preview.current : null
    if (!target) return
    requestedSource.current = null
    target.focus()
    target.scrollIntoView?.({ block: 'start' })
  }, [params, current, missing, formOpen, query])

  return (
    <div className="documents-page">
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      <PatientConcernsPanel patientId={patientId} patientName={patient?.full_name} onAnswered={reloadPatient}
        expected={patient?.open_concern_count} documents={documents} onSource={openSource} sourceDisabled={sending || !documents} />
      <section className="documents-card" aria-labelledby={DOCUMENTS_HEADING} {...dropHandlers}
        // Drawn once the header says how many concerns sit above it, so it never drops.
        style={headingReady ? undefined : { visibility: 'hidden' }}>
        <header className="documents-toolbar">
          <h2 id={DOCUMENTS_HEADING} tabIndex={-1} className="documents-card__title">
            Documents
            {documents && <CountPill count={documents.length} unit={documents.length === 1 ? 'document' : 'documents'} />}
          </h2>
          <label className="documents-search">
            <Search size={16} aria-hidden />
            <input className="input" type="search" aria-label="Search documents" placeholder="Search documents"
              value={query} onChange={event => search(event.target.value)} />
          </label>
          <Button ref={openButton} variant="primary" icon={Upload} hidden={formOpen} onClick={() => openForm(null)}>
            Upload document
          </Button>
          {formOpen && <Button disabled={sending} onClick={() => closeForm()}>Close upload</Button>}
        </header>
        <div className="document-reader">
          <div ref={library} className="document-library card card--flush">
            {!documents ? (
              error ? <StateMessage variant="error" onRetry={tryAgain}>{error}</StateMessage>
                : <StateMessage variant="loading" label="Loading documents" rows={4} />
            ) : !documents.length ? (
              <StateMessage variant="empty" art="documents" title="No documents yet">
                Upload a PDF, PNG or JPG, or drop one here.
              </StateMessage>
            ) : !rows?.length ? (
              <p>No matching documents. <Button onClick={() => search('')}>Clear search</Button></p>
            ) : (
              <>
                <div className="document-sort">
                  <select aria-label="Sort documents" value={sort}
                    onChange={event => { sortBy(event.target.value as SortKey); reverse(false) }}>
                    <option value="uploaded">Upload date</option>
                    <option value="document">File name</option>
                    <option value="date">Document date</option>
                    <option value="uploadedBy">Uploaded by</option>
                    <option value="status">Status</option>
                  </select>
                  <Button size="small" variant="quiet" onClick={() => reverse(!reversed)}>
                    {(sort === 'uploaded') !== reversed ? 'Descending ↓' : 'Ascending ↑'}
                  </Button>
                </div>
                {rows.map(doc => (
                  <button key={doc.id} className="document-record" type="button" aria-label={doc.filename}
                    aria-describedby={`portal-status-${doc.id}`}
                    disabled={sending} aria-pressed={!formOpen && current === doc}
                    onClick={() => {
                      if (formOpen) closeForm(false, doc.id)
                      else select(doc.id)
                      requestAnimationFrame(() => {
                        revealBelow(preview.current, library.current)
                      })
                    }}>
                    <FileIcon filename={doc.filename} />
                    <span>
                      <strong>{doc.filename}</strong>
                      <small><span>{typeText(doc)}</span> · {doc.document_date
                        ? formatDate(doc.document_date) : 'Uploaded ' + formatDate(doc.created_at.slice(0, 10))}</small>
                      <PortalBadge document={doc} id={`portal-status-${doc.id}`} />
                    </span>
                    <DocumentPipeline status={doc.status} factCount={doc.fact_count} compact />
                    <ChevronRight size={16} aria-hidden />
                  </button>
                ))}
              </>
            )}
            {/* A failed reload keeps the list it has and says so under it, so a poll that
                fails and recovers never moves the rows. */}
            {error && documents !== null && <Notice tone="error">{error}</Notice>}
          </div>
          {formOpen ? (
            <UploadForm key={copyOf?.id ?? 'new'} patientId={patientId} file={file} copyOf={copyOf}
              onChoose={choose} onCancel={closeForm} onUploaded={uploaded}
              sending={sending} setSending={setSending} multiple={multiple} />
          ) : missing ? (
            <div className="card">
              <p role="alert" ref={unavailable} tabIndex={-1}>This document is unavailable in this chart.</p>
              <Button onClick={() => { search(''); select(null) }}>Show all</Button>
            </div>
          ) : current && (
            <article className="reader-pane card card--flush" ref={preview} tabIndex={-1} aria-label={current.filename}>
              <DocumentDetail key={current.id} document={current} onRetried={retried}
                onUploadAgain={openForm} onPortalChanged={portalChanged} portalNotice={portalNotice?.words} />
            </article>
          )}
        </div>
        {dragging && (
          <div className="documents-card__drop" aria-hidden="true">
            <CloudUpload focusable="false" size={24} />
            Drop to upload
          </div>
        )}
      </section>
    </div>
  )
}

// --- upload ----------------------------------------------------------------------------

const TYPE_CHOICES: { value: DocumentType; label: string }[] = [
  { value: 'unknown', label: 'Detect automatically' },
  { value: 'prescription', label: 'Prescription' },
  { value: 'lab_report', label: 'Lab report' },
  { value: 'discharge_summary', label: 'Discharge summary' },
]

/** The checks the browser can make before sending. The backend checks the type from the
 * file's first bytes; this only catches what would never reach it as JSON. */
function problemWith(file: File | null): string | null {
  if (!file || !/\.(pdf|png|jpe?g)$/i.test(file.name)) return 'Choose a PDF, PNG or JPG file to upload.'
  if (file.size === 0) return `${file.name} is empty.`
  if (file.size > MAX_UPLOAD_BYTES) return `${file.name} is larger than 10 MB.`
  return null
}

/** A message about one file: it is shown only while that file is the one chosen, so
 * choosing another (here or by a drop on the card) clears it without an effect. */
interface FileMessage {
  file: File | null
  message: string
}

function UploadForm({
  patientId,
  file,
  copyOf,
  onChoose,
  onCancel,
  onUploaded,
  sending,
  setSending,
  multiple,
}: {
  sending: boolean
  setSending: (sending: boolean) => void
  multiple: boolean
  patientId: number
  file: File | null
  /** The failed document this upload is a new copy of: its type and date start filled
   * in and the file hint names it. Null for an ordinary upload. */
  copyOf: PatientDocument | null
  onChoose: (file: File | null) => void
  onCancel: () => void
  onUploaded: (document: PatientDocument) => void
}) {
  const [docType, setDocType] = useState<DocumentType>(copyOf?.doc_type ?? 'unknown')
  const [documentDate, setDocumentDate] = useState(copyOf?.document_date ?? '')
  const [fileError, setFileError] = useState<FileMessage | null>(null)
  const [refused, setRefused] = useState<FileMessage | null>(null)
  const { patient } = useOutletContext<WorkspaceContext>()
  const [checked, check] = useState<File | null>(null)
  const details = !!file && checked === file
  const typeInput = useRef<HTMLSelectElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const limitsId = useId()
  const uploadButton = useRef<HTMLButtonElement>(null)
  // Counts refused sends. The Upload button is disabled while sending, which drops
  // keyboard focus, so each refusal puts it back there; a success closes the form.
  const [refusals, setRefusals] = useState(0)
  useEffect(() => {
    if (refusals > 0) uploadButton.current?.focus()
  }, [refusals])
  useEffect(() => {
    if (details) typeInput.current?.focus()
    else input.current?.focus()
  }, [details])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending || multiple) return
    const problem = problemWith(file)
    if (problem) {
      setFileError({ file, message: problem })
      input.current?.focus()
      return
    }
    if (!file) return
    if (!details) {
      check(file)
      return
    }
    if (!patient) return
    setSending(true)
    setRefused(null)
    try {
      onUploaded(await api.uploadDocument(patientId, { file, docType, documentDate: documentDate || null }))
    } catch (caught) {
      // nginx answers 413 with its own page, so name the file here instead.
      setRefused({
        file,
        message:
          caught instanceof ApiError && caught.status === 413
            ? `${file.name} is larger than 10 MB.`
            : errorMessage(caught),
      })
      setRefusals((count) => count + 1)
    } finally {
      setSending(false)
    }
  }

  const shownFileError = fileError && fileError.file === file ? fileError.message : undefined
  const shownRefusal = refused && refused.file === file ? refused.message : undefined
  return (
    <form className="upload-form card" aria-label="Upload a document" onSubmit={submit}>
      <header>
        <h3>Upload document</h3>
        {patient ? <span>{patient.full_name} · {patient.mrn}</span> : <span>Waiting for patient details…</span>}
      </header>
      <div className="upload-steps">
        <span aria-current={!details ? 'step' : undefined}>1&ensp;Choose file</span>
        <span aria-current={details ? 'step' : undefined}>2&ensp;Check details</span>
      </div>
      {!details ? (
        <Field label="File" error={multiple ? 'Choose one file at a time.' : shownFileError} labelHidden>
          {(control) => (
            <div className={file ? 'drop-zone drop-zone--chosen' : 'drop-zone'}>
              <input
                {...control}
                aria-describedby={[limitsId, control['aria-describedby']].filter(Boolean).join(' ')}
                ref={input}
                aria-required="true"
                className="drop-zone__input"
                type="file"
                accept={ACCEPT}
                onChange={(event) => {
                  onChoose(event.target.files?.[0] ?? null)
                  // So choosing the same file again, after a drop, still counts as a change.
                  event.target.value = ''
                }}
              />
              <span className="drop-zone__icon" aria-hidden="true">
                {file ? <FileIcon filename={file.name} bare /> : <CloudUpload focusable="false" size={20} />}
              </span>
              <span className="drop-zone__words">
                <span className="drop-zone__text" aria-hidden={file ? undefined : true}>
                  {file ? (
                    <>
                      Selected: <strong>{file.name}</strong>{' '}
                      <span className="drop-zone__size num">({sizeOf(file.size)})</span>
                    </>
                  ) : (
                    <>
                      Drop a file here or <span className="drop-zone__browse">browse</span>
                    </>
                  )}
                </span>
                <span className="drop-zone__limits" id={limitsId}>
                  {copyOf ? `A new copy of ${copyOf.filename}. ` : ''}
                  {file ? 'Choose again to replace it. ' : ''}PDF, PNG or JPG, up to 10 MB
                </span>
              </span>
            </div>
          )}
        </Field>
      ) : (
        <div className="upload-form__row">
          <strong>{file.name} · {sizeOf(file.size)}</strong>
          <Field label="Document type">
            {(control) => (
              <select
                {...control}
                ref={typeInput}
                disabled={sending}
                value={docType}
                onChange={(event) => setDocType(event.target.value as DocumentType)}
              >
                {TYPE_CHOICES.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Document date (if known)">
            {(control) => (
              <input
                {...control}
                disabled={sending}
                type="date"
                value={documentDate}
                onChange={(event) => setDocumentDate(event.target.value)}
              />
            )}
          </Field>
        </div>
      )}
      <div className="upload-form__actions">
        <small>Use synthetic data only</small>
        <Button onClick={() => details ? check(null) : onCancel()} disabled={sending}>
          {details ? 'Back' : 'Cancel'}
        </Button>
        <Button ref={uploadButton} type="submit" variant="primary" icon={details ? Upload : ArrowRight}
          disabled={sending || (details && !patient)}>
          {sending ? 'Uploading…' : details ? 'Upload' : 'Continue'}
        </Button>
      </div>
      {/* Under the buttons, so the one just pressed stays put. */}
      {shownRefusal && <Notice tone="error">{shownRefusal}</Notice>}
    </form>
  )
}

// --- the list ----------------------------------------------------------------------------

const DETECTING = 'Detecting…'

function typeText(document: PatientDocument): string {
  const stillReading = document.status === 'queued' || document.status === 'reading'
  return document.doc_type === 'unknown' && stillReading ? DETECTING : documentTypeName(document.doc_type)
}

type SortKey = 'uploaded' | 'document' | 'date' | 'uploadedBy' | 'status'

// Status sorts what needs a person first: Failed, then still moving, then Done.
const STATUS_ORDER: Record<DocumentStatus, number> = { failed: 0, reading: 1, queued: 2, done: 3 }

const COMPARE: Record<SortKey, (a: PatientDocument, b: PatientDocument) => number> = {
  uploaded: (a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id,
  document: (a, b) => a.filename.localeCompare(b.filename),
  date: (a, b) => (a.document_date ?? '9999').localeCompare(b.document_date ?? '9999'),
  uploadedBy: (a, b) => a.uploaded_by_name.localeCompare(b.uploaded_by_name),
  status: (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status],
}

function DocumentDetail({
  document,
  onRetried,
  onUploadAgain,
  onPortalChanged,
  portalNotice,
}: {
  document: PatientDocument
  onRetried: (document: PatientDocument) => void
  onUploadAgain: (document: PatientDocument) => void
  onPortalChanged: (document: PatientDocument, words: string) => void
  /** What the last change to this document's portal setting did. */
  portalNotice?: string
}) {
  const [retrying, setRetrying] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)
  const link = useRef<HTMLAnchorElement>(null)

  async function retry() {
    setRetrying(true)
    setRetryError(null)
    try {
      const queued = await api.retryDocument(document.id)
      // The retry control disappears when queued. Keep focus on this document.
      link.current?.focus()
      onRetried(queued)
    } catch (caught) {
      setRetryError(errorMessage(caught))
    } finally {
      setRetrying(false)
    }
  }

  const { patient } = useOutletContext<WorkspaceContext>()
  const facts = useChartEvidence().filter(f => f.document_id === document.id)
  const [conflicts, setConflicts] = useState<number | null>()
  const [chosen, choose] = useState(1)
  const pages = [...new Set([1, ...facts.map(f => f.extracted.page)])].sort((a, b) => a - b)
  const page = pages.includes(chosen) ? chosen : 1
  const done = document.status === 'done'

  useEffect(() => {
    if (!done || !document.fact_count) return
    let live = true
    api.conflicts(document.patient_id).then(view => {
      if (live) setConflicts(view.conflicts.filter(c =>
        c.status === 'open' && c.facts.some(f => f.document_id === document.id)).length)
    }, () => { if (live) setConflicts(null) })
    return () => { live = false }
  }, [done, document.id, document.patient_id, document.fact_count])

  return (
    <>
      <header>
        <span>{typeText(document)} · {document.document_date ? formatDate(document.document_date)
          : 'Uploaded ' + formatDate(document.created_at.slice(0, 10))}</span>
        <a ref={link} href={documentFileUrl(document.id)} target="_blank" rel="noreferrer">
          Original <ExternalLink size={15} aria-hidden />
        </a>
      </header>
      <div className="reader-body">
        <h3>{document.filename}</h3>
        <small>Uploaded by {document.uploaded_by_name}</small>
        <PortalVisibility document={document} patient={patient} onChanged={onPortalChanged} />
        <div role="status" className="documents-portal-notice">{portalNotice}</div>
        {!done ? (
          <DocumentPipeline status={document.status}
            failureReason={document.failure_reason ?? `${document.filename} could not be read.`}
            filename={document.filename} onRetry={retry} retrying={retrying}
            retryError={retryError} onUploadAgain={() => onUploadAgain(document)} />
        ) : (
          <>
            {/* Above the text, so it stays put however long the page is. The page picker comes
                with the facts, so it takes a place in this row. */}
            <footer>
              {document.fact_count > 0 && (
                <Link to={`/patients/${document.patient_id}/facts?document=${document.id}`}>
                  View {factsText(document.fact_count)} <ArrowRight aria-hidden size={15} />
                </Link>
              )}
              {conflicts !== undefined && conflicts !== 0 && document.fact_count > 0 && (
                <Link to={`/patients/${document.patient_id}/conflicts?document=${document.id}`}>
                  Review {conflicts ?? ''} {conflicts === 1 ? 'conflict' : 'conflicts'} <ArrowRight aria-hidden size={15} />
                </Link>
              )}
              {pages.length > 1 && (
                <select className="input" aria-label="Preview page" value={page} onChange={event => choose(Number(event.target.value))}>
                  {pages.map(n => <option key={n} value={n}>Page {n}</option>)}
                </select>
              )}
            </footer>
            <div className="reader-page">
              <ReaderText key={page} documentId={document.id} page={page}
                quotes={facts.filter(f => f.extracted.page === page).map(f => f.extracted.quote)} />
            </div>
          </>
        )}
      </div>
    </>
  )
}

function ReaderText({ documentId, page, quotes }: { documentId: number; page: number; quotes: string[] }) {
  const [source, setSource] = useState<PageText | null>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let live = true
    api.pageText(documentId, page).then(
      data => { if (live) setSource(data) },
      () => { if (live) setSource(null) },
    )
    return () => { live = false }
  }, [documentId, page, attempt])
  if (source === undefined) return <StateMessage variant="loading" label="Loading page" rows={3} />
  if (!source?.text) return (
    <p>Page preview unavailable. Open the original or{' '}
      <Button size="small" onClick={() => { setSource(undefined); retry(attempt + 1) }}>Try again</Button>
    </p>
  )
  return (
    <div className="reader-source">
      <small>{source.source === 'transcription' ? 'Transcription' : 'PDF text'} · Page {page}</small>
      <p>{highlight(source.text, quotes).map((segment, index) =>
        segment.mark === 'none' ? segment.text : <mark key={index}>{segment.text}</mark>)}</p>
    </div>
  )
}

// --- helpers -----------------------------------------------------------------------------

/** An `aria-hidden` icon for the file's kind in a small tile: a picture for PNG and JPG,
 * a page for the rest (PDF). `bare` drops the tile, for the drop zone's own frame. */
function FileIcon({ filename, bare = false }: { filename: string; bare?: boolean }) {
  const Icon = /\.(png|jpe?g)$/i.test(filename) ? FileImage : FileText
  const glyph = <Icon aria-hidden="true" focusable="false" size={bare ? 20 : 16} />
  if (bare) return glyph
  return (
    <span className="record-file-icon" aria-hidden="true">
      {glyph}
    </span>
  )
}

function sizeOf(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function factsText(count: number): string {
  return `${count} ${count === 1 ? 'fact' : 'facts'}`
}

/** What a screen reader hears when a document has been read. */
function readText(document: PatientDocument): string {
  return `${document.filename} is read: ${factsText(document.fact_count)} to review.`
}
