import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DocumentPipeline } from './DocumentPipeline'

describe('DocumentPipeline', () => {
  it('announces why a retry failed', () => {
    render(<DocumentPipeline status="failed" onRetry={vi.fn()} retryError="Could not reach the server." />)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not reach the server.')
  })
})
