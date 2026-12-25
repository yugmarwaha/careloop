import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ExternalLink, FileText, Search, X } from 'lucide-react'
import { api, documentPageUrl, errorMessage, type SearchResult } from '../api/client'
import { Button, Field, Notice, Tip } from '../components'
import './EvidenceSearch.css'

/** The words of a question worth marking in a passage: three letters or more, so "in"
 * and "of" do not light up every line. */
function termsOf(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3))]
}

/** How far into a passage its first match may be before the snippet skips ahead. */
const LEAD = 80

/** `text` cut into runs, those that match a term marked, from a little before the first
 * match when that is far in. A plain search over the
 * lower-cased text, not a RegExp built from the question: SAST flags a pattern built
 * from a value at run time. Lower-casing keeps the length for the scripts in our data. */
function markTerms(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const lower = text.toLowerCase()
  const hits = new Array<boolean>(text.length).fill(false)
  if (lower.length === text.length) {
    for (const term of terms) {
      for (let at = lower.indexOf(term); at !== -1; at = lower.indexOf(term, at + term.length)) {
        hits.fill(true, at, at + term.length)
      }
    }
  }
  // A passage whose first match is far in starts a little before it, so the match
  // shows inside the snippet's three lines.
  const first = hits.indexOf(true)
  let from = 0
  if (first > LEAD) {
    const space = text.lastIndexOf(' ', first - LEAD / 2)
    from = space > 0 ? space + 1 : first - LEAD / 2
  }
  const runs: { text: string; hit: boolean }[] = from > 0 ? [{ text: '… ', hit: false }] : []
  for (let i = from; i < text.length; i++) {
    const last = runs[runs.length - 1]
    if (last && last.hit === hits[i]) last.text += text[i]
    else runs.push({ text: text[i], hit: hits[i] })
  }
  return runs
}

/** Evidence search on the Facts tab (`ST4CP9`): finds the passages in this patient's
 * documents closest in meaning to a question, so a clinician can check a fact against
 * another document. The backend searches only this patient's text and decides
 * nothing: every passage comes back with its file and page, to open and judge. The
 * question's words are marked in each passage, as text.
 *
 * The Facts tab opens it at the top of the facts panel from the toolbar's search
 * button and passes `onClose`: the panel then takes focus into its field, offers a
 * close button, and closes on Escape. Without it (the empty Facts tab, where the panel
 * is the page's one tool) it just sits there. Keys typed in it never reach the fact
 * list's shortcuts (A, C, R, J, K). */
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
  const terms = found ? termsOf(found.query) : []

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
          <div className="evidence-search__field">
            <Search className="evidence-search__glass" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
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
          </div>
          <Button type="submit" disabled={!asked || sending}>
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
      <p className="visually-hidden" id={noteId}>
        Finds passages in this patient’s documents. It decides nothing.
      </p>
      {error && (
        <div className="evidence-search__error">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <p className={found && !sending ? 'evidence-search__status' : 'visually-hidden'} role="status">
        {status}
      </p>
      {found && !sending && found.results.length > 0 && (
        <ol className="evidence-search__results plain-list" aria-label="Passages found">
          {found.results.map((result, index) => (
            <li key={`${result.document_id}:${result.page}:${index}`} className="evidence-search__result">
              <div className="evidence-search__head">
                <FileText className="evidence-search__file" aria-hidden="true" focusable="false" size={14} strokeWidth={2} />
                <h3 className="evidence-search__where">{result.filename} · page {result.page}</h3>
                <a className="evidence-search__open has-tip" href={documentPageUrl(result.document_id, result.page)}
                  target="_blank" rel="noreferrer" aria-label={`Open ${result.filename}, page ${result.page}`}>
                  <ExternalLink className="evidence-search__icon" aria-hidden="true" focusable="false" size={14} strokeWidth={2} />
                  <Tip>Open the original (new tab)</Tip>
                </a>
              </div>
              <p className="evidence-search__text">
                {markTerms(result.text, terms).map((run, at) =>
                  run.hit ? <mark key={at}>{run.text}</mark> : <span key={at}>{run.text}</span>,
                )}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
