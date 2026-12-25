import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'

function Harness({ onConfirm = () => undefined }: { onConfirm?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>Remove Priya Nair</button>
      {open && (
        <ConfirmDialog
          title="Remove access?"
          confirmLabel="Remove access"
          onConfirm={() => {
            onConfirm()
            setOpen(false)
          }}
          onCancel={() => setOpen(false)}
        >
          Priya Nair will no longer see Daniel Reyes.
        </ConfirmDialog>
      )}
    </>
  )
}

function open() {
  const opener = screen.getByRole('button', { name: 'Remove Priya Nair' })
  opener.focus()
  fireEvent.click(opener)
  return opener
}

describe('ConfirmDialog', () => {
  it('is a modal dialog named by its question and described by its sentence', () => {
    render(<Harness />)
    open()
    const dialog = screen.getByRole('dialog', { name: 'Remove access?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('Priya Nair will no longer see Daniel Reyes.')
  })

  it('starts on Cancel, the safe choice', () => {
    render(<Harness />)
    open()
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })

  it('keeps Tab inside the dialog', () => {
    render(<Harness />)
    open()
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    const confirm = screen.getByRole('button', { name: 'Remove access' })
    confirm.focus()
    fireEvent.keyDown(confirm, { key: 'Tab' })
    expect(cancel).toHaveFocus()
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
    expect(confirm).toHaveFocus()
  })

  it('cancels on Escape and returns focus to the button that opened it', () => {
    const onConfirm = vi.fn()
    render(<Harness onConfirm={onConfirm} />)
    const opener = open()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('confirms only from its confirm button, then returns focus', () => {
    const onConfirm = vi.fn()
    render(<Harness onConfirm={onConfirm} />)
    const opener = open()
    fireEvent.click(screen.getByRole('button', { name: 'Remove access' }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(opener).toHaveFocus()
  })
})
