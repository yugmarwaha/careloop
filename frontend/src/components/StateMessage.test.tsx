import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StateMessage } from '.'

afterEach(() => vi.useRealTimers())

describe('StateMessage loading', () => {
  it('shows the skeleton only after 300 ms, hidden from screen readers', () => {
    vi.useFakeTimers()
    const { container } = render(<StateMessage variant="loading" label="Loading facts" rows={4} />)
    expect(container.querySelector('.state-message__skeleton')).toBeNull()
    act(() => vi.advanceTimersByTime(299))
    expect(container.querySelector('.state-message__skeleton')).toBeNull()
    act(() => vi.advanceTimersByTime(1))
    const skeleton = container.querySelector('.state-message__skeleton')
    expect(skeleton).toHaveAttribute('aria-hidden', 'true')
    expect(skeleton?.children).toHaveLength(4)
  })
})
