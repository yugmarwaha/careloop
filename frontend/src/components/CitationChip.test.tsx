import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CitationChip, type CitedFact } from '.'

function chip(facts: CitedFact[] = [{ id: 3 }, { id: 4 }]) {
  render(
    <p>
      He has type 2 diabetes.
      <CitationChip number={1} filename="discharge_lakeview.pdf" page={2} href="/api/documents/1/file#page=2" facts={facts} />
    </p>,
  )
  return screen.getByRole('button', { name: 'Source 1: discharge_lakeview.pdf, page 2' })
}

describe('CitationChip', () => {
  it('shows "1 · p.2", named for its source, closed at first', () => {
    const button = chip()
    expect(button).toHaveTextContent('1 · p.2')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    const popover = document.getElementById(button.getAttribute('aria-controls')!)
    expect(popover).not.toBeVisible()
    expect(screen.queryByRole('link', { name: /Open original/ })).not.toBeInTheDocument()
  })

  it('opens the popover it controls, with the source, the facts and Open original', () => {
    const button = chip()
    fireEvent.click(button)

    expect(button).toHaveAttribute('aria-expanded', 'true')
    const popover = screen.getByRole('group', { name: 'Source 1' })
    expect(popover).toHaveAttribute('id', button.getAttribute('aria-controls'))
    expect(popover).toHaveTextContent('discharge_lakeview.pdf · p. 2')
    expect(popover).toHaveTextContent('This cites 2 clinician-verified facts from this page.')
    const open = screen.getByRole('link', { name: 'Open original: discharge_lakeview.pdf, page 2' })
    expect(open).toHaveTextContent('Open original')
    expect(open).toHaveAttribute('href', '/api/documents/1/file#page=2')
    expect(open).toHaveAttribute('target', '_blank')

    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows each fact’s words, quote and reviewer when it has them, as text', () => {
    fireEvent.click(chip([{ id: 3, text: 'metformin 500 mg twice daily', quote: 'Metformin <b>500</b> mg BID', reviewer: 'Dr. Priya Nair' }]))

    const popover = screen.getByRole('group', { name: 'Source 1' })
    expect(popover).toHaveTextContent('metformin 500 mg twice daily')
    expect(popover).toHaveTextContent('“Metformin <b>500</b> mg BID”')
    expect(popover).toHaveTextContent('Verified by Dr. Priya Nair')
    expect(popover).not.toHaveTextContent('clinician-verified facts from this page')
    expect(popover.querySelector('b')).toBeNull()
  })

  it('closes on Escape from inside the popover and returns focus to the chip', () => {
    const button = chip()
    fireEvent.click(button)
    const open = screen.getByRole('link', { name: /Open original/ })
    open.focus()

    fireEvent.keyDown(open, { key: 'Escape' })

    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveFocus()
  })

  it('closes on a click outside, but not on one inside', () => {
    const button = chip()
    fireEvent.click(button)
    fireEvent.pointerDown(screen.getByRole('group', { name: 'Source 1' }))
    expect(button).toHaveAttribute('aria-expanded', 'true')

    fireEvent.pointerDown(document.body)
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('prints as "[1]": the bracketed number is in the page, hidden from screen readers', () => {
    chip()
    const printed = document.querySelector('.citation-chip__print')
    expect(printed?.tagName).toBe('SUP')
    expect(printed).toHaveTextContent('[1]')
    expect(printed).toHaveAttribute('aria-hidden', 'true')
  })
})
