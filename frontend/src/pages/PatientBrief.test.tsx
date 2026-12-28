import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { PatientBrief } from './PatientBrief'

function showBrief(kind: 'conflicts' | 'reading' | 'failed' | 'facts', dates: (string | null)[] = []) {
  const docs = [
    { id: 11, filename: 'queued.pdf', status: 'queued', created_at: '2026-03-01', document_date: null },
    { id: 12, filename: 'failed.pdf', status: 'failed', created_at: '2026-04-01', document_date: null },
  ]
  const facts = docs.map((doc, i) => ({
    id: 21 + i, document_id: doc.id, document_filename: doc.filename, status: 'pending',
    current: { name: 'Waiting fact', fact_date: dates[i] ?? null },
    extracted: { quote: 'Passage ' + i, page: i + 1 },
  }))
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/documents')) return Response.json(docs)
    if (url.endsWith('/facts')) return Response.json(facts)
    return Response.json({ conflicts: [{ status: 'open', reasons: ['Difference'], facts }] })
  })
  render(<MemoryRouter><PatientBrief id={5} kind={kind} label="Loading" /></MemoryRouter>)
}

describe('Patient brief', () => {
  it('falls back to the clinical fact date before considering order, independently of upload time', async () => {
    showBrief('conflicts', ['2026-01-14', '2026-01-10'])
    const first = await screen.findByRole('link', { name: /Latest/ })
    expect(first).toHaveTextContent('Passage 0')
  })

  it.each([null, '2026-01-14'])('does not infer chronology for a missing or tied date (%s)', async date => {
    showBrief('conflicts', ['2026-01-14', date])
    await screen.findByText('Difference')
    expect(screen.queryByText(/Latest|Prior/)).not.toBeInTheDocument()
    expect(screen.getAllByText('Source')).toHaveLength(2)
  })

  it.each([
    ['reading','queued.pdf','documents?document=11'],
    ['failed','failed.pdf','documents?document=12'],
    ['facts','Waiting fact','facts?fact=21'],
  ] as const)('links directly to the %s item in the brief', async (kind, reason, path) => {
    showBrief(kind, ['2026-01-14', '2026-01-10'])
    await screen.findByText(reason)
    expect(screen.getByRole('link', { name: 'Review chart' })).toHaveAttribute('href', '/patients/5/' + path)
  })
})
