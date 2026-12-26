import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Card } from '.'

describe('Card', () => {
  it('is a region named by its title', () => {
    render(<Card title="Extracted facts">…</Card>)
    expect(screen.getByRole('region', { name: 'Extracted facts' })).toBeInTheDocument()
  })
})
