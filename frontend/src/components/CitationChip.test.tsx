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
  it('shows each fact’s words, quote and reviewer when it has them, as text', () => {
    fireEvent.click(chip([{ id: 3, text: 'metformin 500 mg twice daily', quote: 'Metformin <b>500</b> mg BID', reviewer: 'Dr. Priya Nair' }]))

    const popover = screen.getByRole('group', { name: 'Source 1' })
    expect(popover).toHaveTextContent('metformin 500 mg twice daily')
    expect(popover).toHaveTextContent('“Metformin <b>500</b> mg BID”')
    expect(popover).toHaveTextContent('Verified by Dr. Priya Nair')
    expect(popover).not.toHaveTextContent('clinician-verified facts from this page')
    expect(popover.querySelector('b')).toBeNull()
  })

  it('does not claim that missing evidence is still verified', () => {
    fireEvent.click(chip())
    const popover = screen.getByRole('group', { name: 'Source 1' })
    expect(popover).not.toHaveTextContent('clinician-verified')
    expect(popover).toHaveTextContent('2 citations')
  })

  it('closes on a click outside, but not on one inside', () => {
    const button = chip()
    fireEvent.click(button)
    fireEvent.pointerDown(screen.getByRole('group', { name: 'Source 1' }))
    expect(button).toHaveAttribute('aria-expanded', 'true')

    fireEvent.pointerDown(document.body)
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })
})
