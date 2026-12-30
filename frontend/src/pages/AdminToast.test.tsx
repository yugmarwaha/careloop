import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AdminToast } from './AdminToast'

it('keeps its status region mounted, then closes on request or after six seconds', () => {
  vi.useFakeTimers()
  try {
    const dismiss = vi.fn()
    const { rerender } = render(<AdminToast message="" onDismiss={dismiss} />)
    const status = screen.getByRole('status')
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<AdminToast message="Saved" onDismiss={dismiss} />)
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toHaveTextContent('Saved')
    fireEvent.click(screen.getByRole('button'))
    expect(dismiss).toHaveBeenCalledTimes(1)
    act(() => { vi.advanceTimersByTime(6000) })
    expect(dismiss).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})
