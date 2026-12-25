import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SourceViewer } from '.'
import type { FactValues, PageText, ReviewFact } from '../api/client'

const NONE = {
  dose: null, dose_unit_text: null, frequency: null, route: null, active: null,
  reaction: null, value: null, value_text: null, value_unit_text: null, fact_date: null,
}

function fact(id: number, name: string, quote: string, page = 2, extra: Partial<ReviewFact> = {}): ReviewFact {
  const values: FactValues = { ...NONE, kind: 'medication', name }
  return {
    id, patient_id: 5, document_id: 1, document_filename: 'discharge_lakeview.pdf',
    status: 'pending', problems: [], needs_acknowledgement: false,
    extracted: { ...values, quote, page, confidence: 0.97 },
    correction: null, current: values, normalized_name: null, drug_class: null, review: null,
    ...extra,
  }
}

const PAGES: Record<string, PageText> = {
  '1:1': { page: 1, text: 'Admitted with chest pain.\nAspirin 81 mg daily', source: 'pdf_text' },
  '1:2': {
    page: 2,
    text: 'Allergies: Penicillin (rash).\nDischarge medications:\n1. Metformin 500 mg by mouth twice daily',
    source: 'pdf_text',
  },
  '1:3': { page: 3, text: '<b>Follow up</b> in two weeks', source: 'transcription' },
}

const PENICILLIN = fact(2, 'penicillin', 'Penicillin (rash)')
const METFORMIN = fact(1, 'metformin', 'Metformin 500 mg by mouth twice daily')
const ASPIRIN = fact(5, 'aspirin', 'Aspirin 81 mg daily', 1)

/** Answers `GET /api/documents/{id}/pages/{page}` from PAGES, 404 in words otherwise. */
function fakePages() {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url)
    const match = url.match(/^\/api\/documents\/(\d+)\/pages\/(\d+)$/)
    const page = match && PAGES[`${match[1]}:${match[2]}`]
    return page ? Response.json(page) : Response.json({ detail: 'This page has no text to show.' }, { status: 404 })
  }))
  return calls
}

async function loaded(page: number) {
  const source = screen.getByRole('region', { name: `discharge_lakeview.pdf · page ${page}` })
  await within(source).findByRole('region', { name: `Text of discharge_lakeview.pdf, page ${page}` })
  return source
}

describe('SourceViewer, as SourcePage did', () => {
  it('shows the fact’s page with its quote selected and the other quotes marked', async () => {
    const calls = fakePages()
    render(<SourceViewer fact={PENICILLIN} quotes={[METFORMIN, PENICILLIN, ASPIRIN]} />)

    const source = screen.getByRole('region', { name: 'discharge_lakeview.pdf · page 2' })
    expect(within(source).getByText('Loading the page…')).toBeInTheDocument()
    await waitFor(() => expect(source.querySelector('.evidence--selected')).toHaveTextContent('Penicillin (rash)'))
    // A quote from another page is not marked here.
    expect([...source.querySelectorAll('.evidence--quote')].map((m) => m.textContent)).toEqual([
      'Metformin 500 mg by mouth twice daily',
    ])
    expect(within(source).getByRole('region', { name: 'Text of discharge_lakeview.pdf, page 2' }))
      .toHaveAttribute('tabindex', '0')
    expect(within(source).getByRole('link', { name: 'Open the original, page 2' }))
      .toHaveAttribute('href', '/api/documents/1/file#page=2')
    expect(calls).toEqual(['/api/documents/1/pages/2'])
    // No page count or list: no page controls.
    expect(within(source).queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument()
    expect(within(source).queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('marks the selected quote as current, with a mark the keyboard can reach by Jump to quote', async () => {
    fakePages()
    render(<SourceViewer fact={PENICILLIN} quotes={[PENICILLIN]} />)
    const source = await loaded(2)
    const selected = source.querySelector('.evidence--selected')!
    expect(selected.tagName).toBe('MARK')
    expect(selected).toHaveAttribute('aria-current', 'true')

    fireEvent.click(within(source).getByRole('button', { name: 'Jump to quote' }))
    expect(selected).toHaveFocus()
  })

  it('says in words when the quote is not on the page, and offers no jump', async () => {
    fakePages()
    render(<SourceViewer fact={fact(4, 'ckd', 'CKD stage 2, stable')} quotes={[]} />)
    const source = await loaded(2)
    expect(within(source).getByText('This fact’s quote was not found on this page.'))
      .toHaveClass('source-viewer__missing')
    expect(within(source).queryByRole('button', { name: 'Jump to quote' })).not.toBeInTheDocument()
  })

  it('says why when the page cannot be shown, and still links the original', async () => {
    fakePages()
    render(<SourceViewer fact={fact(6, 'x', 'anything', 9)} quotes={[]} />)
    const source = screen.getByRole('region', { name: 'discharge_lakeview.pdf · page 9' })
    expect(await within(source).findByText('This page has no text to show.')).toBeInTheDocument()
    expect(within(source).getByRole('link', { name: 'Open the original, page 9' })).toBeInTheDocument()
  })

  it('shows a transcribed page as plain text, with the notice to compare', async () => {
    fakePages()
    render(<SourceViewer fact={fact(7, 'follow up', 'in two weeks', 3)} quotes={[]} />)
    const source = await loaded(3)
    expect(within(source).getByText(/The AI transcribed this text from an image/)).toBeInTheDocument()
    expect(source.querySelector('b')).toBeNull()
    expect(source).toHaveTextContent('<b>Follow up</b> in two weeks')
  })

  it('goes to the new fact’s page when another fact is chosen', async () => {
    fakePages()
    const { rerender } = render(<SourceViewer fact={PENICILLIN} quotes={[PENICILLIN, ASPIRIN]} />)
    await loaded(2)
    rerender(<SourceViewer fact={ASPIRIN} quotes={[PENICILLIN, ASPIRIN]} />)
    const source = await loaded(1)
    await waitFor(() => expect(source.querySelector('.evidence--selected')).toHaveTextContent('Aspirin 81 mg daily'))
  })
})

describe('SourceViewer toolbar', () => {
  it('titles the toolbar with the file name, and the page too when there is no page control', async () => {
    fakePages()
    render(<SourceViewer fact={PENICILLIN} quotes={[]} />)
    const source = await loaded(2)
    const title = source.querySelector('.source-viewer__title')!
    expect(title).toHaveTextContent('discharge_lakeview.pdf · page 2')
    // The card's heading stays for screen readers, but is not drawn.
    expect(within(source).getByRole('heading', { name: 'discharge_lakeview.pdf · page 2' })).toHaveClass('visually-hidden')
  })

  it('shows only the file name when a page control carries the page, and gives the title to `leading`', async () => {
    fakePages()
    const { unmount } = render(<SourceViewer fact={PENICILLIN} quotes={[]} pageCount={3} />)
    let source = await loaded(2)
    expect(source.querySelector('.source-viewer__title')).toHaveTextContent(/^discharge_lakeview\.pdf$/)
    // "‹ 2 / 3 ›": the menu holds the page, the total follows it.
    expect(source.querySelector('.source-viewer__total')).toHaveTextContent('/ of 3')
    unmount()

    render(<SourceViewer fact={PENICILLIN} quotes={[]} pageCount={3} leading={<span>Picker</span>} />)
    source = await loaded(2)
    expect(within(source).getByText('Picker')).toBeInTheDocument()
    expect(source.querySelector('.source-viewer__title')).toBeNull()
  })

  it('groups the page control, the text size and the page tools', async () => {
    fakePages()
    render(<SourceViewer fact={PENICILLIN} quotes={[]} pageCount={3} />)
    const source = await loaded(2)
    const groups = within(source).getAllByRole('group')
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual(['Pages', 'Text size', 'Page tools'])
    expect(within(groups[0]).getByRole('combobox', { name: 'Page' })).toHaveValue('2')
    expect(within(groups[1]).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Smaller text', 'Larger text'])
    expect(within(groups[2]).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Jump to quote', 'Expand page'])
    expect(within(groups[2]).getByRole('link', { name: 'Open the original, page 2' })).toBeInTheDocument()
  })
})

describe('SourceViewer page controls', () => {
  it('moves between pages with the buttons and the menu, and announces each change', async () => {
    fakePages()
    render(<SourceViewer fact={PENICILLIN} quotes={[PENICILLIN, ASPIRIN]} pageCount={3} />)
    let source = await loaded(2)
    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()

    fireEvent.click(within(source).getByRole('button', { name: 'Previous page' }))
    source = await loaded(1)
    expect(status).toHaveTextContent('Showing page 1 of 3.')
    expect(within(source).getByRole('button', { name: 'Previous page' })).toBeDisabled()
    // Other facts' quotes are marked on their own page; the selected one is not here.
    expect(source.querySelector('.evidence--quote')).toHaveTextContent('Aspirin 81 mg daily')
    expect(source.querySelector('.evidence--selected')).toBeNull()
    expect(within(source).queryByText(/was not found/)).not.toBeInTheDocument()
    expect(within(source).getByRole('link', { name: 'Open the original, page 1' }))
      .toHaveAttribute('href', '/api/documents/1/file#page=1')

    fireEvent.change(within(source).getByRole('combobox', { name: 'Page' }), { target: { value: '3' } })
    source = await loaded(3)
    expect(status).toHaveTextContent('Showing page 3 of 3.')
    expect(within(source).getByRole('button', { name: 'Next page' })).toBeDisabled()
    expect(within(source).getByRole('combobox', { name: 'Page' })).toHaveValue('3')
  })

  it('takes a list of pages instead of a count', async () => {
    fakePages()
    render(<SourceViewer fact={PENICILLIN} quotes={[]} pages={[1, 2]} />)
    const source = await loaded(2)
    expect(within(source).getAllByRole('option').map((o) => o.textContent)).toEqual(['1', '2'])
    expect(within(source).getByRole('button', { name: 'Next page' })).toBeDisabled()
    fireEvent.click(within(source).getByRole('button', { name: 'Previous page' }))
    await loaded(1)
    expect(screen.getByRole('status')).toHaveTextContent('Showing page 1.')
  })

  it('changes page with [ and ] while focus is inside the viewer', async () => {
    fakePages()
    render(<SourceViewer fact={PENICILLIN} quotes={[]} pageCount={3} />)
    let source = await loaded(2)
    const text = within(source).getByRole('region', { name: 'Text of discharge_lakeview.pdf, page 2' })
    fireEvent.keyDown(text, { key: ']' })
    source = await loaded(3)
    fireEvent.keyDown(within(source).getByRole('button', { name: 'Previous page' }), { key: '[' })
    await loaded(2)
    // Outside the viewer, the keys do nothing.
    fireEvent.keyDown(document.body, { key: ']' })
    expect(screen.getByRole('region', { name: 'discharge_lakeview.pdf · page 2' })).toBeInTheDocument()
  })

  it('jumps back to the fact’s page and puts focus on its quote', async () => {
    fakePages()
    render(<SourceViewer fact={PENICILLIN} quotes={[PENICILLIN]} pageCount={3} />)
    let source = await loaded(2)
    fireEvent.click(within(source).getByRole('button', { name: 'Next page' }))
    source = await loaded(3)

    fireEvent.click(within(source).getByRole('button', { name: 'Jump to quote' }))
    source = await loaded(2)
    expect(screen.getByRole('status')).toHaveTextContent('Back on page 2 of 3, at the fact’s quote.')
    await waitFor(() => expect(source.querySelector('.evidence--selected')).toHaveFocus())
  })

  it('goes back to the fact’s page when another fact is chosen after moving', async () => {
    fakePages()
    const { rerender } = render(<SourceViewer fact={PENICILLIN} quotes={[]} pageCount={3} />)
    const source = await loaded(2)
    fireEvent.click(within(source).getByRole('button', { name: 'Next page' }))
    await loaded(3)
    rerender(<SourceViewer fact={METFORMIN} quotes={[]} pageCount={3} />)
    await waitFor(() => expect(
      screen.getByRole('region', { name: 'discharge_lakeview.pdf · page 2' }).querySelector('.evidence--selected'),
    ).toHaveTextContent('Metformin 500 mg by mouth twice daily'))
  })
})

describe('SourceViewer text size and reading view', () => {
  it('makes the page text larger and smaller with the buttons and Ctrl or Cmd with + and −', async () => {
    fakePages()
    render(<SourceViewer fact={PENICILLIN} quotes={[]} />)
    const source = await loaded(2)
    const text = within(source).getByRole('region', { name: 'Text of discharge_lakeview.pdf, page 2' })
    expect(text.style.getPropertyValue('--page-zoom')).toBe('1')

    fireEvent.click(within(source).getByRole('button', { name: 'Larger text' }))
    expect(text.style.getPropertyValue('--page-zoom')).toBe('1.125')
    fireEvent.keyDown(text, { key: '=', ctrlKey: true })
    expect(text.style.getPropertyValue('--page-zoom')).toBe('1.25')
    fireEvent.keyDown(text, { key: '-', metaKey: true })
    fireEvent.keyDown(text, { key: '-', metaKey: true })
    fireEvent.keyDown(text, { key: '-', metaKey: true })
    expect(text.style.getPropertyValue('--page-zoom')).toBe('0.875')
    expect(within(source).getByRole('button', { name: 'Smaller text' })).toBeDisabled()
  })

  it('opens the page in a reading view with the quote still marked, and closes it again', async () => {
    fakePages()
    render(<SourceViewer fact={PENICILLIN} quotes={[]} pageCount={3} />)
    const source = await loaded(2)

    fireEvent.click(within(source).getByRole('button', { name: 'Expand page' }))
    const reading = await screen.findByRole('dialog', { name: 'Reading view: discharge_lakeview.pdf · page 2' })
    expect(reading.querySelector('.evidence--selected')).toHaveTextContent('Penicillin (rash)')
    expect(within(reading).getByRole('button', { name: 'Next page' })).toBeInTheDocument()
    expect(within(source).getByText('The page is open in the reading view.')).toBeInTheDocument()

    fireEvent.click(within(reading).getByRole('button', { name: 'Collapse page' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(within(source).getByRole('button', { name: 'Expand page' })).toHaveFocus())
  })
})
