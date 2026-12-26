import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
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
})
