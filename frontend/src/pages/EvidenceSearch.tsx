import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ExternalLink, Search, X } from 'lucide-react'
import { api, documentPageUrl, errorMessage, type SearchResult } from '../api/client'
import { Button, Field, Notice, StateMessage, Tip } from '../components'
import './EvidenceSearch.css'

/** Evidence search on the Facts tab (`ST4CP9`): finds the passages in this patient's
 * documents closest in meaning to a question, so a clinician can check a fact against
 * another document. The backend searches only this patient's text and decides
 * nothing: every passage comes back with its file and page, to open and judge.
 *
 * It is a panel, not a card (decision ymarwaha/034, "Facts tab layout, second pass"):
 * the Facts tab opens it at the top of the facts panel from a search button in the
 * panel's header, and passes `onClose`. With `onClose` the panel takes focus into its
 * field when it opens, offers a close button, and closes on Escape; without it (the
 * empty Facts tab, where the panel is the page's one tool) it just sits there. Keys
 * typed in it never reach the fact list's shortcuts (A, C, R, J, K). */
export default function EvidenceSearch({ patientId, onClose }: { patientId: number; onClose?: () => void }) {
  const noteId = useId()
  const [query, setQuery] = useState('')
  const [sending, setSending] = useState(false)
  // What the last search asked and found; null before the first one.
  const [found, setFound] = useState<{ query: string; results: SearchResult[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const asked = query.trim()
  // One status region, on the page from the start, so screen readers announce each
  // change: a region added with its text already in it is often not read.
  const status = sending
    ? 'Searching…'
    : found
      ? found.results.length === 0
        ? `No passages found for “${found.query}”.`
        : `${found.results.length} ${found.results.length === 1 ? 'passage' : 'passages'} found for “${found.query}”.`
      : ''

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    // The shortcuts belong to the fact list.
    event.stopPropagation()
    if (event.key === 'Escape' && onClose) onClose()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!asked) return
    setSending(true)
    setError(null)
    try {
      setFound({ query: asked, results: await api.search(patientId, asked) })
    } catch (caught: unknown) {
      setFound(null)
      setError(errorMessage(caught))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="evidence-search" aria-label="Evidence search" onKeyDown={onKeyDown}>
      <div className="evidence-search__bar">
        <form className="evidence-search__form" role="search" onSubmit={submit}>
          <Field label="Search this patient's documents" labelHidden>
            {(control) => (
              <input
                {...control}
                autoFocus={onClose !== undefined}
                type="search"
                maxLength={500}
                placeholder="For example: potassium, or stopped lisinopril"
                aria-describedby={noteId}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            )}
          </Field>
          <Button type="submit" icon={Search} disabled={!asked || sending}>
            Search
          </Button>
        </form>
        {onClose && (
          <button type="button" className="evidence-search__close has-tip" onClick={onClose} aria-label="Close search">
            <X className="evidence-search__icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
            <Tip>Close search (Esc)</Tip>
          </button>
        )}
      </div>
      <p className="evidence-search__note" id={noteId}>
        Finds passages in this patient’s documents. It decides nothing.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      <p className={found && !sending && found.results.length === 0 ? 'visually-hidden' : 'evidence-search__status'} role="status">
        {status}
      </p>
      {found && !sending && found.results.length === 0 && (
        <StateMessage variant="empty" title="No passages match">
          Try other words, such as the drug or test name as a document writes it.
        </StateMessage>
      )}
      {found && !sending && found.results.length > 0 && (
        <ol className="evidence-search__results" aria-label="Passages found">
          {found.results.map((result, index) => (
            <li key={`${result.document_id}:${result.page}:${index}`}>
              <h3 className="evidence-search__where">{result.filename} · page {result.page}</h3>
              <p className="evidence-search__text">{result.text}</p>
              <a className="evidence-search__open" href={documentPageUrl(result.document_id, result.page)}
                target="_blank" rel="noreferrer" aria-label={`Open ${result.filename}, page ${result.page}`}>
                Open page {result.page}
                <ExternalLink className="evidence-search__icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              </a>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
