import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ReviewActionBar, type ReviewActionBarProps } from './ReviewActionBar'

function renderBar(props: Partial<ReviewActionBarProps> = {}) {
  const onAction = vi.fn()
  const onShortcutsChange = vi.fn()
  const all: ReviewActionBarProps = {
    name: 'metformin 500 mg', status: 'pending', position: 2, total: 4, busy: false,
    onAction, shortcuts: true, onShortcutsChange, ...props,
  }
  const view = render(<ReviewActionBar {...all} />)
  return { onAction, onShortcutsChange, rerender: (more: Partial<ReviewActionBarProps>) => view.rerender(<ReviewActionBar {...all} {...more} />) }
}

beforeEach(() => window.localStorage.clear())

describe('ReviewActionBar', () => {
  it('lists the shortcuts in a disclosure, with a switch that turns them off', () => {
    const { onShortcutsChange, rerender } = renderBar()
    const toggle = screen.getByRole('button', { name: 'Keyboard shortcuts' })
    expect(screen.getByText('Next fact')).not.toBeVisible()

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Next fact')).toBeVisible()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use keyboard shortcuts' }))
    expect(onShortcutsChange).toHaveBeenCalledWith(false)

    rerender({ shortcuts: false })
    expect(screen.getByRole('button', { name: 'Approve metformin 500 mg' })).not.toHaveAttribute('aria-keyshortcuts')
  })
})
