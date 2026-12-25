import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConcernForm } from './ConcernForm'
import { concern, fakePortal } from './portal.testing'

function open(props: Partial<Parameters<typeof ConcernForm>[0]> = {}) {
  const onSent = vi.fn()
  const onCancel = vi.fn()
  render(<ConcernForm about={{ fact_id: 1 }} onSent={onSent} onCancel={onCancel} {...props} />)
  return { onSent, onCancel, box: screen.getByRole('textbox', { name: /What looks wrong\?/ }) }
}

describe('ConcernForm', () => {
  it('starts in the box, counts the characters, and sends the message', async () => {
    const sent = fakePortal()
    const { onSent, box } = open()
    await waitFor(() => expect(box).toHaveFocus())
    expect(box).toHaveAttribute('maxlength', '1000')

    fireEvent.change(box, { target: { value: 'I take 850 mg.' } })
    expect(screen.getByText('14 of 1,000 characters')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Send to my clinic' }))

    await waitFor(() => expect(onSent).toHaveBeenCalledWith(concern({ fact_id: 1, message: 'I take 850 mg.' })))
    expect(sent.at(-1)).toMatchObject({
      url: '/api/portal/concerns', method: 'POST', body: { fact_id: 1, message: 'I take 850 mg.' },
    })
  })

  it('asks for words before sending a blank message', async () => {
    const sent = fakePortal()
    const { onSent, box } = open()

    fireEvent.change(box, { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send to my clinic' }))

    expect(await screen.findByText('Write what looks wrong.')).toBeInTheDocument()
    expect(box).toHaveAttribute('aria-invalid', 'true')
    expect(onSent).not.toHaveBeenCalled()
    expect(sent.filter((r) => r.method === 'POST')).toEqual([])
  })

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

  it('starts with a suggestion, and Cancel sends nothing', () => {
    const sent = fakePortal()
    const { onCancel, box } = open({ about: { document_id: 2 }, suggestion: 'This is not my document.' })

    expect(box).toHaveValue('This is not my document.')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledOnce()
    expect(sent).toEqual([])
  })
})
