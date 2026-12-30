import { useState } from 'react'
import { createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DateInput } from './DateInput'
import { Field } from './Field'

function Form({ initial = '', max }: { initial?: string; max?: string }) {
  const [value, setValue] = useState(initial)
  return <Field label="Date of birth">{(control) => <DateInput {...control} value={value} onChange={setValue} max={max} />}</Field>
}

/** jsdom has no popovers, so send the events a browser sends when one opens. */
function openCalendar() {
  const panel = document.querySelector('.date-input__panel')!
  for (const name of ['beforeToggle', 'toggle'] as const) {
    const event = createEvent(name.toLowerCase(), panel, { bubbles: false })
    fireEvent(panel, Object.assign(event, { newState: 'open' }))
  }
  return within(screen.getByRole('grid', { hidden: true }))
}

const day = (name: string) => screen.getByRole('button', { name, hidden: true })
const field = () => screen.getByLabelText('Date of birth')

describe('DateInput', () => {
  it('keeps the typed date and its label', () => {
    render(<Form />)
    fireEvent.change(field(), { target: { value: '1990-05-04' } })
    expect(field()).toHaveValue('1990-05-04')
  })

  it('opens on the chosen date, jumps to a year and picks a day', () => {
    render(<Form initial="1990-05-04" max="2026-12-30" />)
    openCalendar()
    expect(day('Friday, May 4, 1990')).toHaveFocus()
    expect(day('Friday, May 4, 1990').closest('td')).toHaveAttribute('aria-selected', 'true')
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '1962' } })
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '8' } })
    fireEvent.click(day('Monday, September 17, 1962'))
    expect(field()).toHaveValue('1962-09-17')
    expect(field()).toHaveFocus()
  })

  it('moves by day, week, month and year with the keyboard', async () => {
    render(<Form initial="2024-01-31" />)
    const grid = openCalendar()
    const press = (key: string, shiftKey = false) => fireEvent.keyDown(document.activeElement!, { key, shiftKey })
    press('PageDown') // February is shorter
    await waitFor(() => expect(day('Thursday, February 29, 2024')).toHaveFocus())
    press('ArrowRight')
    await waitFor(() => expect(day('Friday, March 1, 2024')).toHaveFocus())
    press('ArrowUp')
    await waitFor(() => expect(day('Friday, February 23, 2024')).toHaveFocus())
    press('PageUp', true)
    await waitFor(() => expect(day('Thursday, February 23, 2023')).toHaveFocus())
    expect(grid.getAllByRole('row', { hidden: true })).toHaveLength(7) // every month is the same height
  })

  it('offers no day after the latest one', () => {
    render(<Form initial="2026-12-30" max="2026-12-30" />)
    openCalendar()
    expect(day('Thursday, December 31, 2026')).toBeDisabled()
    expect(day('Next month')).toBeDisabled()
  })
})
