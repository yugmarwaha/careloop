import { useEffect, useId, useRef, useState } from 'react'
import { CircleCheck, ExternalLink, FileText } from 'lucide-react'
import './CitationChip.css'

/** One fact a citation points to. Only `id` is required: a caller passes the words,
 * quote and reviewer when it has them, and the popover shows whatever it is given. */
export interface CitedFact {
  id: number
  /** The fact in words, such as "metformin 500 mg twice daily". */
  text?: string
  /** The words on the source page the fact was read from. */
  quote?: string
  /** Who verified (approved) or corrected it, such as "Dr. Priya Nair". */
  reviewer?: string
}

export interface CitationChipProps {
  /** The source's number, as the Sources list numbers it. */
  number: number
  filename: string
  page: number
  /** Where **Open original** goes: the stored file at this page. */
  href: string
  /** The facts on this page that the claim uses. */
  facts: CitedFact[]
}

/** A citation to one source page, "1 · p.2", set small and raised like a superscript
 * after the sentence, in the AI's violet on a dashed edge: the chip belongs to the model's
 * sentence. It opens a popover with the cited facts and **Open original**, so a claim and
 * its source are on one screen. The facts themselves are clinician-verified, so the
 * popover is neutral, with the reviewer in the human green. A disclosure, not a dialog:
 * Enter or Space toggles it, focus stays on the chip and Tab goes on into the popover,
 * and Escape or a click outside closes it, with Escape returning focus to the chip. On
 * paper it prints as "[1]". */
export function CitationChip({ number, filename, page, href, facts }: CitationChipProps) {
  const [open, setOpen] = useState(false)
  const popoverId = useId()
  const wrapper = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function closeOutside(event: PointerEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])

  const described = facts.filter((fact) => fact.text || fact.quote || fact.reviewer)
  const count = facts.length

  return (
    <span
      ref={wrapper}
      className="citation-chip"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        setOpen(false)
        button.current?.focus()
      }}
    >
      <sup className="citation-chip__print" aria-hidden="true">
        [{number}]
      </sup>
      <button
        ref={button}
        type="button"
        className="citation-chip__button num"
        aria-label={`Source ${number}: ${filename}, page ${page}`}
        aria-expanded={open}
        aria-controls={popoverId}
        onClick={() => setOpen((was) => !was)}
      >
        {number} · p.{page}
      </button>
      {/* Spans, not divs: the chip sits inside a sentence's <p>. */}
      <span id={popoverId} className="citation-chip__popover" role="group" aria-label={`Source ${number}`} hidden={!open}>
        <span className="citation-chip__source num">
          <span className="citation-chip__number" aria-hidden="true">
            {number}
          </span>
          <FileText className="citation-chip__icon" aria-hidden="true" focusable="false" size={14} />
          <span className="citation-chip__file">
            {filename} · p. {page}
          </span>
        </span>
        {described.length > 0 ? (
          described.map((fact) => (
            <span key={fact.id} className="citation-chip__fact">
              {fact.text && <span className="citation-chip__fact-text">{fact.text}</span>}
              {fact.quote && <span className="citation-chip__quote">“{fact.quote}”</span>}
              {fact.reviewer && (
                <span className="citation-chip__reviewer">
                  <CircleCheck className="citation-chip__icon" aria-hidden="true" focusable="false" size={14} />
                  <span>Verified by {fact.reviewer}</span>
                </span>
              )}
            </span>
          ))
        ) : (
          <span className="citation-chip__fact">
            {count === 1
              ? 'This cites 1 clinician-verified fact from this page. Its quote is on the Facts tab.'
              : `This cites ${count} clinician-verified facts from this page. Their quotes are on the Facts tab.`}
          </span>
        )}
        <a
          className="citation-chip__open"
          href={href}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open original: ${filename}, page ${page}`}
        >
          Open original
          <ExternalLink className="citation-chip__icon" aria-hidden="true" focusable="false" size={14} />
        </a>
      </span>
    </span>
  )
}
