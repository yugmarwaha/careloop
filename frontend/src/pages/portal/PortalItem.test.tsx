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
  it("sends the patient to the original for an Unverified fact's amount, with no quote", () => {
    const { card } = show(portalItem({
      verification: 'not_yet_verified', amount_hidden: true, verified_by_name: null, verified_at: null,
    }))

    expect(card).toHaveTextContent('See the original document for the amount')
    expect(card).not.toHaveTextContent('500')
    expect(card).not.toHaveTextContent('Your document says')
    expect(card).toHaveTextContent('Not yet verified')
  })

  it('shows a 409 on the field, and Cancel returns focus to the button', async () => {
    const open = 'You already told the clinic about this. Their answer will show in Messages.'
    fakePortal({ raise: () => Response.json({ detail: open }, { status: 409 }) })
    const { card } = show(portalItem())

    fireEvent.click(within(card).getByRole('button', { name: /Something looks wrong/ }))
    fireEvent.change(screen.getByRole('textbox', { name: /Message to your clinic/ }), { target: { value: 'Again.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review message' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(await screen.findByText(open)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() =>
      expect(within(card).getByRole('button', { name: /Something looks wrong/ })).toHaveFocus())
  })
})
