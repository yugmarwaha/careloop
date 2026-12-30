import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConcernControl } from './ConcernControl'
import { ConcernForm, type ConcernFormProps } from './ConcernForm'
import { concern, fakePortal } from './portal.testing'

function open(props: Partial<ConcernFormProps> = {}) {
  const onSent = vi.fn()
  const onCancel = vi.fn()
  render(<ConcernForm about={{ fact_id: 1 }} targetName="metformin" onSent={onSent} onCancel={onCancel} {...props} />)
  return { onSent, onCancel, box: screen.getByRole('textbox') }
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}

describe('ConcernForm', () => {
  it('reviews the exact target and text before sending, preserving edits as plain text', async () => {
    const sent = fakePortal()
    const { box, onSent } = open()
    expect(screen.getByRole('dialog', { name: 'Something looks wrong' })).toHaveTextContent('metformin')
    expect(box).toHaveFocus()
    expect(box).toHaveAccessibleName(/Message to your clinic/)
    const draft = '  Check <b>this</b> again.  '
    fireEvent.change(box, { target: { value: draft } })
    click('Review message')
    expect(screen.getByRole('heading', { name: 'Review your message' })).toHaveFocus()
    expect(screen.getByText(draft.trim())).toBeVisible()
    click('Edit message')
    const edited = screen.getByRole('textbox')
    expect(edited).toHaveFocus()
    expect(edited).toHaveValue(draft)
    fireEvent.change(edited, { target: { value: '  Check the date. ' } })
    click('Review message')
    expect(sent).toHaveLength(0)
    click('Send message')
    await waitFor(() => expect(onSent).toHaveBeenCalledOnce())
    expect(sent).toEqual([{ method: 'POST', url: '/api/portal/concerns', body: { fact_id: 1, message: 'Check the date.' } }])
  })

  it('rejects blank or too long messages and accepts the full limit', () => {
    const sent = fakePortal()
    const { box } = open()
    for (const value of ['   ', 'Please check. '.repeat(72)]) {
      fireEvent.change(box, { target: { value } })
      click('Review message')
      expect(box).toHaveAttribute('aria-invalid', 'true')
      expect(box).toHaveFocus()
    }
    fireEvent.change(box, { target: { value: 'Check it. '.repeat(100) } })
    expect(box).toHaveAccessibleDescription(/1,000 of 1,000 characters/)
    click('Review message')
    expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
    expect(sent).toHaveLength(0)
  })

  it('returns to the draft on refusal and permits retry', async () => {
    const limit = 'You have sent 20 messages in the last 24 hours, the most allowed.'
    const raise = vi.fn()
      .mockReturnValueOnce(Response.json({ detail: limit }, { status: 429 }))
      .mockReturnValueOnce(Response.json(concern({ fact_id: 1, message: 'One more.' })))
    fakePortal({ raise })
    const { onSent, box } = open()
    fireEvent.change(box, { target: { value: 'One more.' } })
    click('Review message')
    click('Send message')
    expect(await screen.findByText(limit)).toBeVisible()
    expect(screen.getByRole('textbox')).toHaveFocus()
    expect(screen.getByRole('textbox')).toHaveValue('One more.')
    expect(onSent).not.toHaveBeenCalled()
    click('Review message')
    click('Send message')
    await waitFor(() => expect(onSent).toHaveBeenCalledOnce())
  })

  it('keeps the dialog open while sending and prevents repeated submission', async () => {
    let finish!: (response: Response) => void
    const fetch = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve }))
    vi.stubGlobal('fetch', fetch)
    const { onSent, onCancel } = open({ suggestion: 'Check this file.' })
    click('Review message')
    click('Send message')
    const sending = screen.getByRole<HTMLButtonElement>('button', { name: 'Sending…' })
    expect(sending).toBeDisabled()
    fireEvent.submit(sending.form!)
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    expect(onCancel).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledOnce()
    finish(Response.json(concern({ fact_id: 1, message: 'Check this file.' })))
    await waitFor(() => expect(onSent).toHaveBeenCalledOnce())
  })

  it('returns focus on Escape or Close, including from review in Spanish', () => {
    const sent = fakePortal()
    const name = 'resumen-de-la-visita-del-equipo-de-atención.pdf'
    render(<ConcernControl about={{ document_id: 4 }} targetName={name} label="Hay un problema"
      open={false} onSent={vi.fn()} spanish suggestion="Este documento no es mío." />)
    const trigger = screen.getByRole('button', { name: 'Hay un problema' })
    fireEvent.click(trigger)
    expect(screen.getByRole('textbox')).toHaveValue('Este documento no es mío.')
    click('Revisar mensaje')
    const dialog = screen.getByRole('dialog', { name: 'Revisa tu mensaje' })
    expect(dialog).toHaveTextContent(name)
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger).toHaveFocus()
    fireEvent.click(trigger)
    click('Cerrar')
    expect(trigger).toHaveFocus()
    expect(sent).toHaveLength(0)
  })
})
