// Finding a fact's quote in its page's text, so a screen can highlight the evidence
// beside the fact. Fact review uses it; the conflicts screen can use it for both sides.

/** One run of page text: plain, another fact's quote, or the quote of the fact the
 * user is looking at. A screen renders each as text (`<mark>` for the last two), never
 * as HTML: the page came from an uploaded file. */
export interface Segment {
  text: string
  mark: 'none' | 'quote' | 'selected'
}

/** Where `quote` first appears in `text`, as [start, end), or null when it does not.
 * Matches as a reader would: any case, and any run of spaces or line breaks for a
 * space, because a PDF's text layer breaks lines wherever the page did. The backend's
 * quote-on-page check (RT4CP5) should match by the same rule, so a fact it passes is
 * always highlighted here. */
export function findQuote(text: string, quote: string): [number, number] | null {
  // A plain search over folded text, not a RegExp built from the quote: the quote comes
  // from the model, and SAST (Semgrep) flags any regex built from a value at run time.
  const needle = fold(quote.trim()).folded
  if (needle === '') return null
  const page = fold(text)
  const at = page.folded.indexOf(needle)
  if (at === -1) return null
  return [page.origin[at], page.origin[at + needle.length - 1] + 1]
}

/** `text` lower-cased with each run of whitespace as one space, and for each folded
 * character the index in `text` it came from, so a match maps back to the page. */
function fold(text: string): { folded: string; origin: number[] } {
  let folded = ''
  const origin: number[] = []
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i])) {
      if (folded.endsWith(' ')) continue
      folded += ' '
      origin.push(i)
      continue
    }
    // Lower-casing can lengthen a character (İ becomes i and a dot): each unit points back.
    for (const unit of text[i].toLowerCase()) {
      folded += unit
      origin.push(i)
    }
  }
  return { folded, origin }
}

/** `text` cut into segments, with every quote that is on the page marked, and
 * `selected` (one of `quotes`) marked apart from the rest. Where two quotes overlap,
 * the selected one wins, so the fact under review is always fully visible. */
export function highlight(text: string, quotes: string[], selected?: string): Segment[] {
  const marks: Segment['mark'][] = new Array<Segment['mark']>(text.length).fill('none')
  for (const quote of quotes) {
    const range = findQuote(text, quote)
    if (range) marks.fill(marks[range[0]] === 'selected' ? 'selected' : 'quote', range[0], range[1])
  }
  const chosen = selected === undefined ? null : findQuote(text, selected)
  if (chosen) marks.fill('selected', chosen[0], chosen[1])

  const segments: Segment[] = []
  for (let i = 0; i < text.length; i++) {
    const last = segments[segments.length - 1]
    if (last && last.mark === marks[i]) last.text += text[i]
    else segments.push({ text: text[i], mark: marks[i] })
  }
  return segments
}
