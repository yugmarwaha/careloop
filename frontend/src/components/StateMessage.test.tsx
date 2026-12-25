import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StateMessage } from '.'

afterEach(() => vi.useRealTimers())

describe('StateMessage loading', () => {
  it('is a busy status region with text for screen readers', () => {
    render(<StateMessage variant="loading" label="Loading facts" />)
    const region = screen.getByRole('status')
    expect(region).toHaveAttribute('aria-busy', 'true')
    expect(region).toHaveTextContent('Loading facts')
  })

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

describe('StateMessage empty', () => {
  it('shows a title, a sentence and the next step', () => {
    render(
      <StateMessage variant="empty" title="No documents yet" action={<a href="/up">Upload one</a>}>
        Upload the first one with the form.
      </StateMessage>,
    )
    expect(screen.getByText('No documents yet')).toBeInTheDocument()
    expect(screen.getByText('Upload the first one with the form.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Upload one' })).toHaveAttribute('href', '/up')
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('StateMessage error', () => {
  it('is an alert with a Try again button that calls onRetry', () => {
    const onRetry = vi.fn()
    render(
      <StateMessage variant="error" onRetry={onRetry}>
        Could not load the facts.
      </StateMessage>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the facts.')
    screen.getByRole('button', { name: 'Try again' }).click()
    expect(onRetry).toHaveBeenCalledOnce()
  })
})
