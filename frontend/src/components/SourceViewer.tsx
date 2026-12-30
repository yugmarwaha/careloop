import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import {
  ChevronLeft, ChevronRight, Crosshair, ExternalLink, FileText, FileX, Maximize2, Minimize2, ScanText, TriangleAlert, ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { api, documentPageUrl, errorMessage, type PageText, type ReviewFact } from '../api/client'
import { highlight } from '../evidence'
import { Button } from './Button'
import { Select } from './Select'
import { Tip } from './Tip'
import './SourceViewer.css'

export interface SourceViewerProps {
  /** The fact under review. The viewer opens on its page with its quote selected, and
   * goes back there whenever a different fact is passed. */
  fact: ReviewFact
  /** Facts whose quotes are marked too, more lightly. Each is marked on its own page
   * only; the list may include `fact`. */
  quotes: ReviewFact[]
  /** The document's page count, or the pages that can be shown. Either one shows the
   * page controls; with neither, the viewer stays on the fact's page. */
  pageCount?: number
  pages?: number[]
  /** The screen's own title control for the start of the toolbar, such as the Facts
   * tab's document picker, which stands in for the file name. Left out, the toolbar
   * starts with the file name as plain bold text. */
  leading?: ReactNode
}

type Loaded = { key: string; text: PageText | null; error?: string }

/** The page text's sizes, as multiples of its base size (16 px, 18 px in the reading
 * view). Index 1 is the start. */
const ZOOMS = [0.875, 1, 1.125, 1.25, 1.5, 1.75, 2] as const
const START_ZOOM = 1

/** A fact's source page, as the evidence check read it: the text on a white sheet of
 * paper over a quiet desk, every quote on it marked in pale yellow and the selected
 * fact's quote in full yellow. The text is rendered as text, never
 * HTML: it came from an uploaded file. Fact review and conflicts share it.
 *
 * One toolbar row above the desk holds everything that moves the view (decision
 * ymarwaha/034): the title at the start (the screen's `leading` control when it passes
 * one, such as the Facts tab's document picker, else the file name), then quiet icon
 * buttons, each named in a `Tip`: the page control "‹ 1 / 3 ›" with `[` and `]` (only
 * with `pageCount` or `pages`), the text size (also Ctrl/Cmd with − and +, 0 resets),
 * **Jump to quote**, Open the original and **Expand page**. Expand opens the same viewer
 * as a modal `<dialog>` reading view with larger text; Escape or **Collapse page**
 * closes it and focus returns to Expand page. The card's name, "file · page N", is a
 * hidden heading.
 *
 * `.source-viewer__page` is the scroll box (the desk), with the sheet inside it, so a
 * screen can cap its height, as the conflicts list does. */
export function SourceViewer({ fact, quotes, pageCount, pages, leading }: SourceViewerProps) {
  const { document_id: documentId, document_filename: filename } = fact
  const factPage = fact.extracted.page
  const pageList = pages ?? (pageCount ? Array.from({ length: pageCount }, (_, i) => i + 1) : null)

  // The page the reader moved to, tied to the fact it was moved from, so choosing
  // another fact goes back to that fact's page without an effect resetting state.
  const factKey = `${fact.id}:${factPage}`
  const [moved, setMoved] = useState<{ factKey: string; page: number } | null>(null)
  const page = moved?.factKey === factKey ? moved.page : factPage
  const onFactPage = page === factPage

  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const key = `${documentId}:${page}`
  const selectedMark = useRef<HTMLElement>(null)
  const jumping = useRef(false)
  const [zoom, setZoom] = useState(START_ZOOM)
  const [expanded, setExpanded] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const expandButton = useRef<HTMLButtonElement>(null)

  // The reading view is a modal dialog: the page behind it is inert, so focus stays in
  // it, and Escape closes it (the dialog's own cancel). Closing by either way ends here.
  useEffect(() => {
    const box = dialog.current
    if (!expanded || !box) return
    if (!box.open) {
      if (typeof box.showModal === 'function') box.showModal()
      else box.setAttribute('open', '') // jsdom has no showModal
    }
    box.querySelector<HTMLElement>('.source-viewer__page')?.focus()
    function closed() {
      setExpanded(false)
      // After React has put the card's viewer back.
      requestAnimationFrame(() => expandButton.current?.focus())
    }
    box.addEventListener('close', closed)
    return () => box.removeEventListener('close', closed)
  }, [expanded])

  function collapse() {
    const box = dialog.current
    if (box?.open && typeof box.close === 'function') box.close()
    setExpanded(false) // also where close() is missing or fires no event (jsdom)
    requestAnimationFrame(() => expandButton.current?.focus())
  }

  useEffect(() => {
    let live = true
    api.pageText(documentId, page).then(
      (text) => live && setLoaded({ key, text }),
      (caught: unknown) => live && setLoaded({ key, text: null, error: errorMessage(caught) }),
    )
    return () => {
      live = false
    }
  }, [documentId, page, key])

  // Bring the selected quote into view inside the page box, when a fact is chosen or
  // after Jump to quote, which also puts focus on it.
  useEffect(() => {
    const mark = selectedMark.current
    if (!mark) return
    scrollIntoBox(mark)
    if (jumping.current) {
      jumping.current = false
      mark.focus()
    }
  }, [fact.id, loaded, expanded])

  const current = loaded?.key === key ? loaded : null
  const onPage = quotes.filter((other) => other.extracted.page === page).map((other) => other.extracted.quote)
  const segments = current?.text
    ? highlight(current.text.text, onPage, onFactPage ? fact.extracted.quote : undefined)
    : []
  const found = segments.some((segment) => segment.mark === 'selected')

  const position = pageList ? pageList.indexOf(page) : -1
  const previous = position > 0 ? pageList![position - 1] : null
  const next = pageList && position >= 0 && position < pageList.length - 1 ? pageList[position + 1] : null
  const ofTotal = pageCount ? ` of ${pageCount}` : ''

  function show(target: number) {
    if (target === page) return
    setMoved({ factKey, page: target })
    setAnnouncement(`Showing page ${target}${ofTotal}.`)
  }

  function jumpToQuote() {
    jumping.current = true
    if (!onFactPage) {
      setMoved(null)
      setAnnouncement(`Back on page ${factPage}${ofTotal}, at the fact’s quote.`)
      return
    }
    const mark = selectedMark.current
    if (mark) {
      jumping.current = false
      scrollIntoBox(mark)
      mark.focus()
    }
  }

  function resize(step: number) {
    setZoom((at) => Math.min(ZOOMS.length - 1, Math.max(0, at + step)))
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const step = { '+': 1, '=': 1, '-': -1, _: -1, '0': 0 }[event.key]
      if (step === undefined) return
      event.preventDefault() // the page's text, not the browser's zoom
      if (step === 0) setZoom(START_ZOOM)
      else resize(step)
      return
    }
    if (!pageList || event.altKey) return
    if (event.key !== '[' && event.key !== ']') return
    event.preventDefault()
    const target = event.key === '[' ? previous : next
    if (target !== null) show(target)
  }

  // Jump to quote is offered whenever it leads somewhere: back from another page, or
  // to the quote on this page once it is found.
  const canJump = !onFactPage || found

  const title = `${filename} · page ${page}`
  const headingId = useId()
  const viewer = (
    // Keys bubble here from every control inside, so [ ], Ctrl/Cmd + and − work
    // wherever focus is in the viewer; each control keeps its own keys.
    <div className="source-viewer" onKeyDown={onKeyDown}>
      <div className="source-viewer__toolbar">
        <div className="source-viewer__lead">
          {leading ?? (
            <p className="source-viewer__title">
              <FileText className="source-viewer__title-icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              {filename}
              {/* With no page control, the page is part of the title. */}
              {!pageList && <span className="source-viewer__title-page"> · page {page}</span>}
            </p>
          )}
        </div>
        <div className="source-viewer__tools">
          {pageList && (
            <div className="source-viewer__group" role="group" aria-label="Pages">
              <Button
                variant="quiet"
                size="small"
                icon={ChevronLeft}
                className="source-viewer__step has-tip"
                disabled={previous === null}
                onClick={() => previous !== null && show(previous)}
                aria-label="Previous page"
              >
                <Tip placement="start">Previous page ([)</Tip>
              </Button>
              <label className="source-viewer__select">
                <span className="visually-hidden">Page</span>
                <Select value={page} onChange={(event) => show(Number(event.target.value))}>
                  {!pageList.includes(page) && <option value={page}>{page}</option>}
                  {pageList.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </label>
              <span className="num source-viewer__total">
                <span aria-hidden="true">/ </span>
                <span className="visually-hidden">of </span>
                {pageCount ?? Math.max(...pageList)}
              </span>
              <Button
                variant="quiet"
                size="small"
                icon={ChevronRight}
                className="source-viewer__step has-tip"
                disabled={next === null}
                onClick={() => next !== null && show(next)}
                aria-label="Next page"
              >
                <Tip>Next page (])</Tip>
              </Button>
            </div>
          )}
          <div className="source-viewer__group" role="group" aria-label="Text size">
            <Button
              variant="quiet"
              size="small"
              icon={ZoomOut}
              className="source-viewer__step has-tip"
              disabled={zoom === 0}
              onClick={() => resize(-1)}
              aria-label="Smaller text"
            >
              <Tip>Smaller text</Tip>
            </Button>
            <Button
              variant="quiet"
              size="small"
              icon={ZoomIn}
              className="source-viewer__step has-tip"
              disabled={zoom === ZOOMS.length - 1}
              onClick={() => resize(1)}
              aria-label="Larger text"
            >
              <Tip>Larger text</Tip>
            </Button>
          </div>
          <div className="source-viewer__group" role="group" aria-label="Page tools">
            {current?.text && (canJump || pageList) && (
              <Button
                variant="quiet"
                size="small"
                icon={Crosshair}
                className="source-viewer__step has-tip"
                disabled={!canJump}
                onClick={jumpToQuote}
                aria-label="Jump to quote"
              >
                <Tip>Jump to quote</Tip>
              </Button>
            )}
            <a
              className="source-viewer__tool has-tip"
              href={documentPageUrl(documentId, page)}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open the original, page ${page}`}
            >
              <ExternalLink className="source-viewer__icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              <Tip>Open the original (new tab)</Tip>
            </a>
            {expanded ? (
              <Button
                variant="quiet"
                size="small"
                icon={Minimize2}
                className="source-viewer__step has-tip"
                onClick={collapse}
                aria-label="Collapse page"
              >
                <Tip>Collapse page (Esc)</Tip>
              </Button>
            ) : (
              <button
                ref={expandButton}
                type="button"
                className="source-viewer__tool has-tip"
                aria-haspopup="dialog"
                onClick={() => setExpanded(true)}
                aria-label="Expand page"
              >
                <Maximize2 className="source-viewer__icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
                <Tip>Expand page</Tip>
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {current === null ? (
        <div className="source-viewer__desk">
          <div className="source-viewer__page source-viewer__page--waiting">
            <div className="source-viewer__sheet" aria-hidden="true">
              {[92, 64, 78, 40, 86, 70, 55].map((width, index) => (
                <span key={index} className="skeleton source-viewer__line" style={{ width: `${width}%` }} />
              ))}
            </div>
            <span className="visually-hidden">Loading the page…</span>
          </div>
        </div>
      ) : current.text === null ? (
        <div className="source-viewer__desk">
          <div className="source-viewer__page source-viewer__page--empty">
            <p className="source-viewer__state">
              <FileX className="source-viewer__state-icon" aria-hidden="true" focusable="false" size={20} strokeWidth={1.75} />
              {current.error}
            </p>
          </div>
        </div>
      ) : (
        <>
          {current.text.source === 'transcription' && (
            <p className="source-viewer__note source-viewer__note--ai">
              <ScanText className="source-viewer__icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              The AI transcribed this text from an image. Open the original to compare.
            </p>
          )}
          {onFactPage && !found && (
            <p className="source-viewer__note source-viewer__missing">
              <TriangleAlert className="source-viewer__icon" aria-hidden="true" focusable="false" size={16} strokeWidth={2} />
              This fact’s quote was not found on this page.
            </p>
          )}
          <div className="source-viewer__desk">
            <div
              className="source-viewer__page"
              style={{ '--page-zoom': ZOOMS[zoom] } as CSSProperties}
              tabIndex={0}
              role="region"
              aria-label={`Text of ${filename}, page ${page}`}
            >
              <div className="source-viewer__sheet">
                {segments.map((segment, index) =>
                  segment.mark === 'none' ? (
                    <span key={index}>{segment.text}</span>
                  ) : segment.mark === 'selected' ? (
                    <mark
                      key={index}
                      ref={selectedMark}
                      tabIndex={-1}
                      aria-current="true"
                      className="evidence evidence--selected"
                    >
                      {segment.text}
                    </mark>
                  ) : (
                    <mark key={index} className="evidence evidence--quote">
                      {segment.text}
                    </mark>
                  ),
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )

  return (
    <section className="card source-viewer__card" aria-labelledby={headingId}>
      <h2 id={headingId} className="visually-hidden">
        {title}
      </h2>
      {expanded ? (
        <p className="source-viewer__state source-viewer__state--away">The page is open in the reading view.</p>
      ) : (
        viewer
      )}
      {expanded && (
        <dialog ref={dialog} className="source-viewer__dialog" aria-label={`Reading view: ${title}`}>
          {viewer}
        </dialog>
      )}
    </section>
  )
}

/** Scroll the page box, not the window, so the mark shows. `scrollIntoView` would
 * scroll the window too, moving the screen whenever the tab opens. */
function scrollIntoBox(mark: HTMLElement) {
  const box = mark.closest<HTMLElement>('.source-viewer__page')
  if (!box) return
  const top = mark.offsetTop
  if (top < box.scrollTop || top + mark.offsetHeight > box.scrollTop + box.clientHeight) {
    box.scrollTop = Math.max(0, top - box.clientHeight / 3)
  }
}
