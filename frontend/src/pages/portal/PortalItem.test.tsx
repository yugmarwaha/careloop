import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { PortalItem as Item } from '../../api/client'
import { fakePortal, portalItem } from './portal.testing'
import { PortalItem } from './PortalItem'

function show(item: Item, concernDate: string | null = null) {
  const onConcernSent = vi.fn()
  render(<PortalItem item={item} concernDate={concernDate} onConcernSent={onConcernSent} />)
  return { onConcernSent, card: screen.getByRole('article', { name: item.name }) }
}

describe('PortalItem', () => {
  it('shows a medicine in plain words, where it came from and what the document says', () => {
    const { card } = show(portalItem())

    expect(within(card).getByRole('heading', { name: 'metformin' })).toBeInTheDocument()
    expect(card).toHaveTextContent('500 mg · 2 times a day · by mouth')
    expect(card).toHaveTextContent('Verified by clinician')
    const source = within(card).getByRole('link', { name: 'Discharge summary, 3 Jun 2026, page 2' })
    expect(source).toHaveAttribute('href', '/api/portal/documents/1/file#page=2')
    expect(card).toHaveTextContent("Your document says: 'Metformin 500 mg twice daily'")
    expect(within(card).getByRole('button', { name: 'Something looks wrong with metformin' }))
      .toHaveTextContent('Something looks wrong')
  })

  it('says a medicine was stopped, an allergy its reaction, and a result its value and date', () => {
    show(portalItem({ fact_id: 2, name: 'aspirin', active: false, dose: 81, how_often: null, how_taken: null }))
    show(portalItem({ fact_id: 3, kind: 'allergy', name: 'penicillin', reaction: 'rash' }))
    show(portalItem({
      fact_id: 4, kind: 'lab_result', name: 'HbA1c', value: 7.2, value_unit_text: '%',
      date: null, document_date: '2026-10-02',
    }))

    expect(screen.getByRole('article', { name: 'aspirin' })).toHaveTextContent('81 mg · Stopped')
    expect(screen.getByRole('article', { name: 'penicillin' })).toHaveTextContent('rash')
    expect(screen.getByRole('article', { name: 'HbA1c' })).toHaveTextContent('7.2 % · 2 Oct 2026')
  })

  it("sends the patient to the original for an Unverified fact's amount, with no quote", () => {
    const { card } = show(portalItem({
      verification: 'not_yet_verified', amount_hidden: true, dose: null, dose_unit_text: null,
      quote: null, verified_by_name: null, verified_at: null,
    }))

    expect(card).toHaveTextContent('See the original document for the amount')
    expect(card).not.toHaveTextContent('500')
    expect(card).not.toHaveTextContent('Your document says')
    expect(card).toHaveTextContent('Not yet verified')
  })

  it('warns gently when the records disagree about it', () => {
    const { card } = show(portalItem({ in_open_conflict: true }))

    expect(card).toHaveTextContent('Your records do not agree about this. Your clinic is checking it.')
  })

  it('shows when the patient told the clinic, in place of the button', () => {
    const { card } = show(portalItem({ open_concern: true }), '2026-12-04T09:00:00Z')

    expect(card).toHaveTextContent('You told the clinic about this on 4 Dec 2026')
    expect(within(card).queryByRole('button')).toBeNull()
  })

  it('sends a concern, then moves focus to the line that says so', async () => {
    const sent = fakePortal()
    const { card, onConcernSent } = show(portalItem())

    fireEvent.click(within(card).getByRole('button', { name: 'Something looks wrong with metformin' }))
    fireEvent.change(within(card).getByRole('textbox'), { target: { value: 'I take 850 mg.' } })
    fireEvent.click(within(card).getByRole('button', { name: 'Send to my clinic' }))

    const told = await within(card).findByText('You told the clinic about this on 5 Dec 2026')
    await waitFor(() => expect(told).toHaveFocus())
    expect(onConcernSent).toHaveBeenCalledOnce()
    expect(sent.at(-1)?.body).toEqual({ fact_id: 1, message: 'I take 850 mg.' })
  })

  it('shows a 409 on the field, and Cancel returns focus to the button', async () => {
    const open = 'You already told the clinic about this. Their answer will show in Messages.'
    fakePortal({ raise: () => Response.json({ detail: open }, { status: 409 }) })
    const { card } = show(portalItem())

    fireEvent.click(within(card).getByRole('button', { name: /Something looks wrong/ }))
    fireEvent.change(within(card).getByRole('textbox'), { target: { value: 'Again.' } })
    fireEvent.click(within(card).getByRole('button', { name: 'Send to my clinic' }))
    expect(await within(card).findByText(open)).toBeInTheDocument()

    fireEvent.click(within(card).getByRole('button', { name: 'Cancel' }))
    await waitFor(() =>
      expect(within(card).getByRole('button', { name: /Something looks wrong/ })).toHaveFocus())
  })

  it('shows markup in a name and a quote as text', () => {
    const { card } = show(portalItem({ name: '<img src=x onerror=alert(1)>', quote: '<b>500</b> mg' }))

    expect(within(card).getByRole('heading', { name: '<img src=x onerror=alert(1)>' })).toBeInTheDocument()
    expect(card).toHaveTextContent("Your document says: '<b>500</b> mg'")
    expect(card.querySelector('img, b')).toBeNull()
  })
})
