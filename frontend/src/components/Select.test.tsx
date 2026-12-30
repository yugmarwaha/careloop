import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Select } from './Select'

it('reserves room for every option, however its words are built', () => {
  render(
    <Select aria-label="Page" defaultValue="1">
      <option value="">All</option>
      {[1, 2].map((n) => <option key={n} value={n}>Page {n}</option>)}
    </Select>,
  )
  const select = screen.getByRole('combobox', { name: 'Page' })
  expect(select).toHaveAttribute('data-labels', 'All\nPage 1\nPage 2')
  expect(select).toHaveValue('1')
})
