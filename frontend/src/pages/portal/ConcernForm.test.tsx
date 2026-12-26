import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConcernForm } from './ConcernForm'
import { fakePortal } from './portal.testing'

function open(props: Partial<Parameters<typeof ConcernForm>[0]> = {}) {
  const onSent = vi.fn()
  const onCancel = vi.fn()
  render(<ConcernForm about={{ fact_id: 1 }} onSent={onSent} onCancel={onCancel} {...props} />)
  return { onSent, onCancel, box: screen.getByRole('textbox', { name: /What looks wrong\?/ }) }
}

describe('ConcernForm', () => {
  it("shows the server's refusal on the field", async () => {
    const limit = 'You have sent 20 messages in the last 24 hours, the most allowed.'
    fakePortal({ raise: () => Response.json({ detail: limit }, { status: 429 }) })
    const { onSent, box } = open()

    fireEvent.change(box, { target: { value: 'One more.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send to my clinic' }))

    expect(await screen.findByText(limit)).toBeInTheDocument()
    expect(box).toHaveFocus()
    expect(onSent).not.toHaveBeenCalled()
  })
})
