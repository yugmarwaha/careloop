import { fireEvent, render, screen } from '@testing-library/react'
import type { KeyboardEvent } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ReviewActionBar, type ReviewActionBarProps } from './ReviewActionBar'
import { reviewShortcut } from './reviewShortcuts'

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
  it('offers the decisions for the selected fact, Approve first and primary, with their keys', () => {
    const { onAction } = renderBar()

    expect(screen.getByRole('group', { name: 'Review metformin 500 mg' })).toHaveTextContent('Fact 2 of 4')
    const approve = screen.getByRole('button', { name: 'Approve metformin 500 mg' })
    expect(approve).toHaveClass('button--primary')
    expect(approve).toHaveAttribute('aria-keyshortcuts', 'A')
    expect(screen.getByRole('button', { name: 'Correct metformin 500 mg' })).toHaveAttribute('aria-keyshortcuts', 'C')
    expect(screen.getByRole('button', { name: 'Reject metformin 500 mg' })).toHaveAttribute('aria-keyshortcuts', 'R')
    expect(screen.getByRole('button', { name: 'Next' })).toHaveAttribute('aria-keyshortcuts', 'J')
    expect(screen.getByRole('button', { name: 'Previous' })).toHaveAttribute('aria-keyshortcuts', 'K')
    fireEvent.click(approve)
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(onAction.mock.calls).toEqual([['approve'], ['next']])
  })

  it('leaves out the decision already made, and offers Use AI values on a corrected fact', () => {
    const { rerender } = renderBar({ status: 'approved' })
    expect(screen.queryByRole('button', { name: /^Approve/ })).not.toBeInTheDocument()

    rerender({ status: 'rejected' })
    expect(screen.queryByRole('button', { name: /^Reject/ })).not.toBeInTheDocument()

    rerender({ status: 'corrected' })
    expect(screen.getByRole('button', { name: 'Use AI values for metformin 500 mg' })).toHaveTextContent('Use AI values')
  })

  it('disables Previous on the first fact and Next on the last', () => {
    const { rerender } = renderBar({ position: 1, total: 2 })
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    rerender({ position: 2 })
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  })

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

  it('shows the last decision with Undo, and a refusal as an alert', () => {
    const onUndo = vi.fn()
    const onDismiss = vi.fn()
    renderBar({
      refused: 'Your access was removed.',
      undo: { message: 'Approved: penicillin (rash).', label: 'Undo approving penicillin (rash)', busy: false, error: null, onUndo, onDismiss },
    })

    expect(screen.getByRole('alert')).toHaveTextContent('Your access was removed.')
    expect(screen.getByText('Approved: penicillin (rash).')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo approving penicillin (rash)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss this message' }))
    expect(onUndo).toHaveBeenCalled()
    expect(onDismiss).toHaveBeenCalled()
  })

  it('puts focus back on a button once it is enabled again', () => {
    const { rerender } = renderBar({ busy: true, focus: { action: 'approve', request: 1 } })
    expect(screen.getByRole('button', { name: 'Approve metformin 500 mg' })).not.toHaveFocus()
    rerender({ busy: false, focus: { action: 'approve', request: 1 } })
    expect(screen.getByRole('button', { name: 'Approve metformin 500 mg' })).toHaveFocus()
  })
})

describe('reviewShortcut', () => {
  function press(key: string, target: Element, extra: Partial<KeyboardEvent<HTMLElement>> = {}) {
    return reviewShortcut({ key, target, altKey: false, ctrlKey: false, metaKey: false, repeat: false, ...extra } as unknown as KeyboardEvent<HTMLElement>)
  }

  it('maps A, C, R, J and K, in either case, and nothing else', () => {
    const button = document.createElement('button')
    expect(['a', 'C', 'r', 'j', 'K', 'x'].map((key) => press(key, button))).toEqual(
      ['approve', 'correct', 'reject', 'next', 'previous', null])
  })

  it('is never a shortcut in a field or form, with a modifier, or held down', () => {
    const form = document.createElement('form')
    const inForm = form.appendChild(document.createElement('button'))
    const input = document.createElement('input')
    const button = document.createElement('button')
    expect(press('a', input)).toBeNull()
    expect(press('a', inForm)).toBeNull()
    expect(press('a', button, { metaKey: true })).toBeNull()
    expect(press('a', button, { repeat: true })).toBeNull()
  })
})
