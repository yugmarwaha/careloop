import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowUpRight, FileText, Search, X } from 'lucide-react'
import { api, documentPageUrl, errorMessage, type Patient, type SearchResult } from '../api/client'
import { useText } from '../preferences/context'
import './EvidenceSearch.css'

/** The words of a question worth marking in a passage: three letters or more, so "in"
 * and "of" do not light up every line. */
function termsOf(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3))]
}

// Never build a regular expression from the query or interpret a passage as HTML.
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
  const runs: { text: string; hit: boolean }[] = []
  for (let i = 0; i < text.length; i++) {
    const last = runs[runs.length - 1]
    if (last && last.hit === hits[i]) last.text += text[i]
    else runs.push({ text: text[i], hit: hits[i] })
  }
  return runs
}

interface SearchProps {
  patientId: number
  patient?: Patient | null
}

export default function EvidenceSearch(props: SearchProps) {
  return <SearchTrigger key={props.patientId} {...props} />
}

function SearchTrigger({ patientId, patient }: SearchProps) {
  const { title } = useText().evidenceSearch
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" className="evidence-trigger" ref={trigger}
        aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <Search size={16} aria-hidden="true" />
        {title}
      </button>
      {open && (
        <SearchDialog patientId={patientId} patient={patient} onClose={() => {
          setOpen(false)
          trigger.current?.focus({ preventScroll: true })
        }} />
      )}
    </>
  )
}

type SearchState =
  | { status: 'idle' | 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; query: string; results: SearchResult[] }

function SearchDialog({ patientId, patient, onClose }: SearchProps & { onClose: () => void }) {
  const { evidenceSearch: words, tryAgain } = useText()
  const titleId = useId()
  const chartId = useId()
  const descriptionId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [state, setState] = useState<SearchState>({ status: 'idle' })
  const [dates, setDates] = useState<Map<number, string | null>>()
  const request = useRef(0)

  useLayoutEffect(() => {
    const modal = dialog.current!
    if (modal.showModal) modal.showModal()
    else modal.setAttribute('open', '') // jsdom
    input.current?.focus()
    return () => modal.close?.()
  }, [])

  // Search can still return passages when the optional file metadata is unavailable.
  useEffect(() => {
    let live = true
    api.documents(patientId).then(
      (files) => {
        if (live) setDates(new Map(files.map(file => [file.id, file.document_date])))
      },
      () => undefined,
    )
    return () => { live = false }
  }, [patientId])

  function close() {
    dialog.current?.close?.()
    onClose()
  }

  function change(value: string) {
    setQuery(value)
    if (!value.trim() || state.status === 'error') {
      // A late response must not repopulate a cleared field.
      request.current++
      setState({ status: 'idle' })
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const asked = query.trim()
    if (!asked || state.status === 'loading') return
    const id = ++request.current
    setState({ status: 'loading' })
    try {
      const results = await api.search(patientId, asked)
      if (request.current === id) setState({ status: 'ready', query: asked, results })
    } catch (caught: unknown) {
      if (request.current === id) setState({ status: 'error', message: errorMessage(caught) })
    }
  }

  const terms = state.status === 'ready' ? termsOf(state.query) : []
  const status = state.status === 'loading' ? words.busy
    : state.status === 'ready' ? words.results(state.results.length, state.query)
    : state.status === 'error' ? ''
    : dates?.size === 0 ? words.empty : words.prompt

  return (
    <dialog className="evidence-search" ref={dialog} aria-labelledby={titleId}
      aria-describedby={chartId}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape') {
          event.preventDefault()
          close()
        }
      }}
      onCancel={event => { event.preventDefault(); close() }}
      onClick={event => { if (event.target === event.currentTarget) close() }}>
      <div className="evidence-search__panel">
        <header>
          <div>
            <h2 id={titleId}>{words.title}</h2>
            <small id={chartId}>{patient ? `${patient.full_name} · ${patient.mrn}` : words.noIdentity}</small>
          </div>
          <button type="button" className="evidence-search__close" aria-label={words.close} onClick={close}>
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        <form role="search" aria-label={words.title} onSubmit={submit}>
          <label>
            <Search size={18} aria-hidden="true" />
            <input ref={input} type="search" autoComplete="off" maxLength={500}
              aria-label={words.field} aria-describedby={descriptionId} placeholder={words.placeholder} value={query}
              onChange={event => change(event.target.value)} />
          </label>
          <button type="submit" disabled={!query.trim() || state.status === 'loading'}>
            {state.status === 'error' ? tryAgain : words.submit}
          </button>
        </form>
        <span id={descriptionId} className="visually-hidden">{words.description}</span>
        <p role="status">{status}</p>
        {state.status === 'error' && <p role="alert">{state.message}</p>}
        {state.status === 'ready' && state.results.length > 0 && (
          <ol aria-label={words.list}>
            {state.results.map(({ document_id, filename, page, text }, index) => {
              const date = dates?.get(document_id)
              return (
                <li key={`${document_id}:${page}:${index}`}>
                  <div>
                    <a href={documentPageUrl(document_id, page)} target="_blank" rel="noreferrer"
                      aria-label={words.open(filename, page)}>
                      <FileText size={16} aria-hidden="true" />
                      <span>{filename} · {words.page} {page}</span>
                      <ArrowUpRight size={16} aria-hidden="true" />
                    </a>
                    {date && <time dateTime={date}>{words.date(date)}</time>}
                  </div>
                  <blockquote lang="en">
                    {markTerms(text, terms).map((run, at) =>
                      run.hit ? <mark key={at}>{run.text}</mark> : run.text,
                    )}
                  </blockquote>
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </dialog>
  )
}
