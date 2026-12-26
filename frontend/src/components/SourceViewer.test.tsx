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
