import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SortHeader } from './SortHeader'
import { useSortedRows } from './useSortedRows'

type Row = { name: string; waiting: number }
const ROWS: Row[] = [
  { name: 'Daniel Reyes', waiting: 4 },
  { name: 'Aisha Khan', waiting: 0 },
  { name: 'Mei Tanaka', waiting: 9 },
]
const COMPARE = {
  name: (a: Row, b: Row) => a.name.localeCompare(b.name),
  waiting: (a: Row, b: Row) => a.waiting - b.waiting,
}

function Table() {
  const { rows, sort, sortBy } = useSortedRows<Row, keyof typeof COMPARE>(ROWS, COMPARE, { key: 'name', direction: 'ascending' })
  return (
    <table>
      <thead>
        <tr>
          <SortHeader label="Patient" sortKey="name" sort={sort} onSort={sortBy} />
          <SortHeader label="Facts to review" sortKey="waiting" sort={sort} onSort={sortBy} numeric />
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.name}>
            <th scope="row">{row.name}</th>
            <td>{row.waiting}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const names = () => screen.getAllByRole('rowheader').map((cell) => cell.textContent)

describe('SortHeader', () => {
  it('names the column by its label and marks only the sorted one', () => {
    render(<Table />)
    const patient = screen.getByRole('columnheader', { name: 'Patient' })
    expect(patient).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getByRole('columnheader', { name: 'Facts to review' })).not.toHaveAttribute('aria-sort')
    expect(names()).toEqual(['Aisha Khan', 'Daniel Reyes', 'Mei Tanaka'])
  })

  it('sorts by another column, then flips it on a second press', () => {
    render(<Table />)
    const header = screen.getByRole('columnheader', { name: 'Facts to review' })
    fireEvent.click(within(header).getByRole('button'))
    expect(header).toHaveAttribute('aria-sort', 'ascending')
    expect(names()).toEqual(['Aisha Khan', 'Daniel Reyes', 'Mei Tanaka'])
    fireEvent.click(within(header).getByRole('button'))
    expect(header).toHaveAttribute('aria-sort', 'descending')
    expect(names()).toEqual(['Mei Tanaka', 'Daniel Reyes', 'Aisha Khan'])
  })
})
