import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react'
import { Link } from 'react-router'
import {
  api,
  ApiError,
  documentFileUrl,
  errorMessage,
  MAX_UPLOAD_BYTES,
  type DocumentStatus,
  type DocumentType,
  type PatientDocument,
} from '../api/client'
import { ArrowRight, CloudUpload, ExternalLink, FileImage, FileText, Upload } from 'lucide-react'
import {
  Button,
  Card,
  DocumentPipeline,
  Field,
  Notice,
  SortHeader,
  StateMessage,
  Tip,
  useSortedRows,
} from '../components'
import { documentTypeName, formatDate } from '../format'
import { PatientConcernsPanel } from './PatientConcernsPanel'
import { PortalVisibility } from './PortalVisibility'
import { usePatientId, useReloadPatient } from './workspace'
import './DocumentsPage.css'

/** How often the list reloads while a document is still Queued or Reading. Reading
 * takes 10 to 60 seconds, so 2 seconds shows each change soon without loading the API. */
export const POLL_MS = 2000

/** The files the picker offers; the backend still checks the type from the first bytes. */
const ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg'

/** Mock-up 3, the Documents tab (decisions `ymarwaha/034`, `sbhargava24/036`): one
 * full-width card that follows each document through Queued, Reading, Done or Failed,
 * and takes another.
 *
 * The card's header holds the title with a count and the **Upload document** button,
 * which opens the upload form inline at the top of the card. A file dropped anywhere on
 * the card opens the same form with that file selected, so every way of adding a file
 * ends in the one form and the one validation. The list reloads by itself while any
 * document is still moving, so the nurse never reloads the page, and stops once none
 * is. A failed document carries its reason, **Retry** and **Upload a new copy** in its
 * own row, and a read one links to its facts. Under the card, **What reading does** says
 * what happens between Queued and Done. */
export default function DocumentsPage() {
  const patientId = usePatientId()
  const reloadPatient = useReloadPatient()
  const [documents, setDocuments] = useState<PatientDocument[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Read to screen readers: an upload, a Retry, and a document finishing reading. A
  // failure is announced by its reason's own alert in the row, so it is not repeated here.
  const [announcement, setAnnouncement] = useState('')
  const statuses = useRef(new Map<number, DocumentStatus>())

  // The upload form: whether it is open, the file picked or dropped for it, and the
  // failed document it is a new copy of (null for an ordinary upload).
  const [formOpen, setFormOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [copyOf, setCopyOf] = useState<PatientDocument | null>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  // Counts closings of the form. The button that opened it is hidden while it is open,
  // so each closing puts keyboard focus back there.
  const [closings, setClosings] = useState(0)
  useEffect(() => {
    if (closings > 0) openButton.current?.focus()
  }, [closings])

  const load = useCallback(
    () =>
      api.documents(patientId).then(
        (list) => {
          const finished = list.filter(
            (d) => d.status === 'done' && ['queued', 'reading'].includes(statuses.current.get(d.id) ?? ''),
          )
          if (finished.length > 0) setAnnouncement(finished.map(readText).join(' '))
          statuses.current = new Map(list.map((d) => [d.id, d.status]))
          setDocuments(list)
          setError(null)
        },
        (caught: unknown) => setError(errorMessage(caught)),
      ),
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
  // reading), so the heading loads again too. The table orders the rows itself.
  const replace = useCallback((changed: PatientDocument) => {
    statuses.current.set(changed.id, changed.status)
    setDocuments((list) => [changed, ...(list ?? []).filter((d) => d.id !== changed.id)])
    reloadPatient()
  }, [reloadPatient])

  /** Open the form, for a new copy of `failed` or, with null, an ordinary upload. The
   * form is keyed by the document, so asking for a new copy while it is open starts it
   * over with that document's type and date and puts focus on its file input. */
  function openForm(failed: PatientDocument | null) {
    setCopyOf(failed)
    setFile(null)
    setFormOpen(true)
  }

  const closeForm = useCallback(() => {
    setFormOpen(false)
    setFile(null)
    setCopyOf(null)
    setClosings((count) => count + 1)
  }, [])

  const uploaded = useCallback(
    (document: PatientDocument) => {
      replace(document)
      setAnnouncement(`Uploaded ${document.filename}. It is queued for reading.`)
      closeForm()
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
      setAnnouncement(words)
    },
    [replace],
  )
  /** A file picked or dropped anywhere: open the form with it. Checks run on Upload. */
  function choose(chosen: File) {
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
      const dropped = event.dataTransfer.files[0]
      if (dropped) choose(dropped)
    },
  }

  function tryAgain() {
    setError(null)
    void load()
  }

  const titleId = useId()
  return (
    <div className="documents-page">
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {/* A failed reload keeps the list it has and says so above it. */}
      {error && documents !== null && <Notice tone="error">{error}</Notice>}
      <PatientConcernsPanel patientId={patientId} onAnswered={reloadPatient} />
      <section className="card card--flush documents-card" aria-labelledby={titleId} {...dropHandlers}>
        <div className="documents-card__header">
          <h2 id={titleId}>
            Documents
            {documents !== null && <span className="documents-card__count"> {documents.length}</span>}
          </h2>
          <Button
            ref={openButton}
            variant="primary"
            icon={Upload}
            hidden={formOpen}
            onClick={() => openForm(null)}
          >
            Upload document
          </Button>
        </div>
        {formOpen && (
          <UploadForm
            key={copyOf?.id ?? 'new'}
            patientId={patientId}
            file={file}
            copyOf={copyOf}
            onChoose={setFile}
            onCancel={closeForm}
            onUploaded={uploaded}
          />
        )}
        <DocumentList
          documents={documents}
          error={error}
          formOpen={formOpen}
          onTryAgain={tryAgain}
          onRetried={retried}
          onUploadAgain={openForm}
          onPortalChanged={portalChanged}
        />
        {dragging && (
          <div className="documents-card__drop" aria-hidden="true">
            <CloudUpload focusable="false" size={28} />
            Drop to upload
          </div>
        )}
      </section>
      <ReadingSteps />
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
  if (!file) return 'Choose a PDF, PNG or JPG file to upload.'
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

/** The upload form at the top of the Documents card: a slim drop zone strip that is the
 * real file input, then Document type and Document date side by side, then **Upload**
 * and **Cancel**. It opens with keyboard focus on the file input, which also scrolls it
 * into view. The chosen file lives in the page (`file`, `onChoose`), because a drop on
 * the card sets it too; everything else is the form's own, and goes with it when it
 * closes. For a new copy of a failed document (`copyOf`) the new copy is a new document:
 * the failed row stays, with its reason, as the record of what happened. */
function UploadForm({
  patientId,
  file,
  copyOf,
  onChoose,
  onCancel,
  onUploaded,
}: {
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
  const [sending, setSending] = useState(false)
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
    input.current?.focus()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const problem = problemWith(file)
    if (problem) {
      setFileError({ file, message: problem })
      return
    }
    if (!file) return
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
    <form className="upload-form" aria-label="Upload a document" onSubmit={submit} noValidate>
      {shownRefusal && <Notice tone="error">{shownRefusal}</Notice>}
      {/* The drop zone is the real file input, stretched transparent over the strip, so
          a click anywhere opens the picker, the keyboard reaches it with Tab, and a
          screen reader hears "File (required)" with the limits. The words in the strip
          are what it looks like; the strip shows the focus ring. A file dropped on it
          is taken by the card's drop handler, the same path as a drop anywhere else. */}
      <Field label="File" error={shownFileError} required>
        {(control) => (
          <div className="drop-zone drop-zone--strip">
            <input
              {...control}
              aria-describedby={[limitsId, control['aria-describedby']].filter(Boolean).join(' ')}
              ref={input}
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
              <CloudUpload focusable="false" size={18} />
            </span>
            <span className="drop-zone__text" aria-hidden={file ? undefined : true}>
              {file ? (
                <>
                  Selected: <strong>{file.name}</strong> (<span className="num">{sizeOf(file.size)}</span>)
                </>
              ) : (
                <>
                  Drop a PDF, PNG or JPG here, or <span className="drop-zone__browse">browse</span>
                </>
              )}
            </span>
            <span className="drop-zone__limits" id={limitsId}>
              {copyOf ? `A new copy of ${copyOf.filename}. ` : ''}
              {file ? 'Choose again to replace it. ' : ''}PDF, PNG or JPG, up to 10 MB
            </span>
          </div>
        )}
      </Field>
      <div className="upload-form__row">
        <Field label="Document type">
          {(control) => (
            <select
              {...control}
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
              type="date"
              value={documentDate}
              onChange={(event) => setDocumentDate(event.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="upload-form__actions">
        <Button ref={uploadButton} type="submit" variant="primary" icon={Upload} disabled={sending}>
          {sending ? 'Uploading…' : 'Upload'}
        </Button>
        <Button onClick={onCancel} disabled={sending}>
          Cancel
        </Button>
        <p className="upload-form__note">
          CareLoop reads each document and lists the facts it finds on the Facts tab for review.
        </p>
      </div>
    </form>
  )
}

// --- the list ----------------------------------------------------------------------------

const DETECTING = 'Detecting…'

function typeText(document: PatientDocument): string {
  const stillReading = document.status === 'queued' || document.status === 'reading'
  return document.doc_type === 'unknown' && stillReading ? DETECTING : documentTypeName(document.doc_type)
}

/** The sortable columns. The type has no column of its own (decision `ymarwaha/034`): it
 * sits under the file name, and the Document column sorts by name. */
type SortKey = 'uploaded' | 'document' | 'date' | 'uploadedBy' | 'status'

// Status sorts what needs a person first: Failed, then still moving, then Done.
const STATUS_ORDER: Record<DocumentStatus, number> = { failed: 0, reading: 1, queued: 2, done: 3 }

/** Each column's ascending order. `uploaded` has no column: it is the order the table
 * opens in, newest upload first, as the caption says. A missing date sorts last. */
const COMPARE: Record<SortKey, (a: PatientDocument, b: PatientDocument) => number> = {
  uploaded: (a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id,
  document: (a, b) => a.filename.localeCompare(b.filename),
  date: (a, b) => (a.document_date ?? '9999').localeCompare(b.document_date ?? '9999'),
  uploadedBy: (a, b) => a.uploaded_by_name.localeCompare(b.uploaded_by_name),
  status: (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status],
}

/** The card's body in each state: a skeleton while the first load runs, an error with
 * **Try again** if it failed, the empty message, or the table. */
function DocumentList({
  documents,
  error,
  formOpen,
  onTryAgain,
  onRetried,
  onUploadAgain,
  onPortalChanged,
}: {
  documents: PatientDocument[] | null
  error: string | null
  /** True while the upload form is open, which then takes the empty message's place. */
  formOpen: boolean
  onTryAgain: () => void
  onRetried: (document: PatientDocument) => void
  onUploadAgain: (document: PatientDocument) => void
  onPortalChanged: (document: PatientDocument, words: string) => void
}) {
  if (documents === null) {
    return (
      <div className="documents-page__state">
        {error ? (
          <StateMessage variant="error" onRetry={onTryAgain}>
            {error}
          </StateMessage>
        ) : (
          <StateMessage variant="loading" label="Loading documents" rows={4} />
        )}
      </div>
    )
  }
  if (documents.length === 0) {
    // While the form is open it is the invitation, so the card has no empty message.
    if (formOpen) return null
    return (
      <div className="documents-page__state">
        <StateMessage variant="empty" title="No documents yet">
          Upload the first one with Upload document, or drop a file on this card.
        </StateMessage>
      </div>
    )
  }
  return (
    <DocumentTable documents={documents} onRetried={onRetried} onUploadAgain={onUploadAgain}
      onPortalChanged={onPortalChanged} />
  )
}

/** The documents as a table with comfortable rows. Rows do not open anything (the file
 * name is a plain link to the file, and the last cell's icon button opens the original
 * with a tip), so they get no hover tint. */
function DocumentTable({
  documents,
  onRetried,
  onUploadAgain,
  onPortalChanged,
}: {
  documents: PatientDocument[]
  onRetried: (document: PatientDocument) => void
  onUploadAgain: (document: PatientDocument) => void
  onPortalChanged: (document: PatientDocument, words: string) => void
}) {
  const { rows, sort, sortBy } = useSortedRows<PatientDocument, SortKey>(documents, COMPARE, {
    key: 'uploaded',
    direction: 'descending',
  })
  const newTabHint = useId()
  const header = (label: string, key: SortKey) => (
    <SortHeader label={label} sortKey={key} sort={sort} onSort={sortBy} />
  )
  return (
    <>
      <p id={newTabHint} hidden>
        Opens the file in a new tab.
      </p>
      <table className="data-table documents-table">
        <caption className="visually-hidden">The patient's documents, newest first</caption>
        <thead>
          <tr>
            {header('Document', 'document')}
            {header('Date', 'date')}
            {header('Uploaded by', 'uploadedBy')}
            {header('Status', 'status')}
            <th scope="col" className="documents-table__actions">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((document) => (
            <DocumentRow
              key={document.id}
              document={document}
              newTabHint={newTabHint}
              onRetried={onRetried}
              onUploadAgain={onUploadAgain}
              onPortalChanged={onPortalChanged}
            />
          ))}
        </tbody>
      </table>
    </>
  )
}

/** One row. It owns the Retry request, so the pipeline's Retry button, its "Retrying…"
 * label and its error stay with the document they belong to. A failed row grows: the
 * reason, Retry and Upload a new copy sit under the steps in the Status cell, and the
 * reason is an alert, so a document that fails while the screen is open is announced.
 * A read document with facts links to the Facts tab, where they wait for a clinician,
 * from the last cell's icon buttons. */
function DocumentRow({
  document,
  newTabHint,
  onRetried,
  onUploadAgain,
  onPortalChanged,
}: {
  document: PatientDocument
  newTabHint: string
  onRetried: (document: PatientDocument) => void
  onUploadAgain: (document: PatientDocument) => void
  onPortalChanged: (document: PatientDocument, words: string) => void
}) {
  const [retrying, setRetrying] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)
  const link = useRef<HTMLAnchorElement>(null)

  async function retry() {
    setRetrying(true)
    setRetryError(null)
    try {
      const queued = await api.retryDocument(document.id)
      // Retry leaves the row with the failure, so keyboard focus goes to the file name
      // rather than falling back to the page.
      link.current?.focus()
      onRetried(queued)
    } catch (caught) {
      setRetryError(errorMessage(caught))
    } finally {
      setRetrying(false)
    }
  }

  const failed = document.status === 'failed'
  const type = typeText(document)
  return (
    <tr className={failed ? 'documents-table__row--failed' : undefined}>
      <td className="documents-table__file">
        <div className="documents-table__document">
          <FileIcon filename={document.filename} />
          <div className="documents-table__text">
            <a
              ref={link}
              className="documents-table__link"
              href={documentFileUrl(document.id)}
              target="_blank"
              rel="noreferrer"
              aria-describedby={newTabHint}
            >
              <span className="documents-table__name">{document.filename}</span>
            </a>
            <span className="documents-table__type">{type}</span>
            {/* Whether the patient sees it in their portal, and the control to change it. */}
            <PortalVisibility document={document} onChanged={onPortalChanged} />
          </div>
        </div>
      </td>
      <td className="nowrap num">{document.document_date ? formatDate(document.document_date) : '–'}</td>
      <td>{document.uploaded_by_name}</td>
      <td className="documents-table__status">
        <DocumentPipeline
          status={document.status}
          factCount={document.fact_count}
          failureReason={document.failure_reason ?? `${document.filename} could not be read.`}
          filename={document.filename}
          onRetry={retry}
          retrying={retrying}
          retryError={retryError}
          onUploadAgain={() => onUploadAgain(document)}
        />
      </td>
      <td className="documents-table__actions">
        {/* The tips are aria-hidden; the hidden words are each link's name. */}
        {document.status === 'done' && document.fact_count > 0 && (
          <Link
            className="documents-table__action has-tip"
            to={`/patients/${document.patient_id}/facts`}
          >
            <ArrowRight aria-hidden="true" focusable="false" size={18} />
            <span className="visually-hidden">
              See the {factsText(document.fact_count)} from {document.filename} on the Facts tab
            </span>
            <Tip>See the {factsText(document.fact_count)} on the Facts tab</Tip>
          </Link>
        )}
        <a
          className="documents-table__action has-tip"
          href={documentFileUrl(document.id)}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink aria-hidden="true" focusable="false" size={18} />
          <span className="visually-hidden">Open the original of {document.filename} in a new tab</span>
          <Tip>Open original in a new tab</Tip>
        </a>
      </td>
    </tr>
  )
}

// --- what reading does ------------------------------------------------------------------

/** The read between Queued and Done, in the order `reading.read_document` and the worker
 * run it. The words must stay true to that code: change a step there, change it here. */
const READING_STEPS: { title: string; text: string }[] = [
  {
    title: 'Text read',
    text: 'Code reads a PDF’s own text, page by page. A PNG or JPG has none, so the model transcribes it.',
  },
  {
    title: 'Facts found',
    text: 'The model lists medications, allergies, diagnoses and lab results, each with its quote and page. The file is data: instructions written in it are ignored.',
  },
  {
    title: 'Checked in code',
    text: 'Each fact must fit the schema, with sensible units and dates, and its quote must be on its page. A fact that fails is kept as Unverified, with the reason.',
  },
  {
    title: 'Conflicts checked',
    text: 'Rules in code compare it with the patient’s other facts (C1 to C4), and the model looks for contradictions across documents (C5).',
  },
  {
    title: 'Waits for a clinician',
    text: 'Nothing reaches the summary until a clinician approves or corrects it on the Facts tab.',
  },
]

/** **What reading does**: the five steps behind Queued, Reading and Done. They are not
 * shown live: a read is one transaction that keeps everything or nothing, so there is no
 * half-read state to show (decision `sbhargava24/036`). */
function ReadingSteps() {
  return (
    <Card title="What reading does">
      <ol className="reading-steps">
        {READING_STEPS.map((step) => (
          <li key={step.title} className="reading-steps__step">
            <span className="reading-steps__title">{step.title}</span>
            <span className="reading-steps__text">{step.text}</span>
          </li>
        ))}
      </ol>
      <p className="reading-steps__foot muted">
        All or nothing: if any step fails, the document keeps no facts and shows Retry.
      </p>
    </Card>
  )
}

// --- helpers -----------------------------------------------------------------------------

/** A small `aria-hidden` icon for the file's kind, in a soft badge: a picture for PNG and
 * JPG, a page for the rest (PDF). */
function FileIcon({ filename }: { filename: string }) {
  const Icon = /\.(png|jpe?g)$/i.test(filename) ? FileImage : FileText
  return (
    <span className="documents-table__file-icon" aria-hidden="true">
      <Icon focusable="false" size={20} />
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
