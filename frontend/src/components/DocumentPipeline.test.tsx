import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DocumentPipeline } from './DocumentPipeline'

function current() {
  return screen.getAllByRole('listitem').filter((item) => item.getAttribute('aria-current') === 'step')
}

describe('DocumentPipeline', () => {
  it('lists the steps in order, starting at Queued', () => {
    render(<DocumentPipeline status="queued" />)
    const items = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual(['Queued', 'Reading', 'Done'])
    expect(current()).toEqual([items[0]])
  })

  it('marks Reading as the current step', () => {
    render(<DocumentPipeline status="reading" />)
    expect(current().map((item) => item.textContent)).toEqual(['Reading'])
  })

  it('marks Done as current and counts the facts', () => {
    render(<DocumentPipeline status="done" factCount={9} />)
    expect(current().map((item) => item.textContent)).toEqual(['Done · 9 facts'])
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('says "1 fact" for one', () => {
    render(<DocumentPipeline status="done" factCount={1} />)
    expect(screen.getByText('Done · 1 fact')).toBeInTheDocument()
  })

  it('says just Done when no count is given', () => {
    render(<DocumentPipeline status="done" />)
    expect(screen.getByText('Done')).toBeInTheDocument()
  })

  it('shows Failed as the current step with the reason and Retry', () => {
    const onRetry = vi.fn()
    render(
      <DocumentPipeline
        status="failed"
        failureReason="The scan was too faint to read."
        filename="lab.pdf"
        onRetry={onRetry}
      />,
    )
    expect(current().map((item) => item.textContent)).toEqual(['Failed'])
    expect(screen.queryByText('Done')).toBeNull()
    expect(screen.getByText('The scan was too faint to read.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry lab.pdf' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('disables Retry while retrying', () => {
    render(<DocumentPipeline status="failed" onRetry={vi.fn()} retrying />)
    expect(screen.getByRole('button', { name: 'Retrying…' })).toBeDisabled()
  })

  it('announces why a retry failed', () => {
    render(<DocumentPipeline status="failed" onRetry={vi.fn()} retryError="Could not reach the server." />)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not reach the server.')
  })

  it('offers Upload a new copy beside Retry when the screen gives one', () => {
    const onUploadAgain = vi.fn()
    render(<DocumentPipeline status="failed" filename="scan.jpg" onRetry={vi.fn()} onUploadAgain={onUploadAgain} />)
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Retry', 'Upload a new copy'])
    fireEvent.click(screen.getByRole('button', { name: 'Upload a new copy of scan.jpg' }))
    expect(onUploadAgain).toHaveBeenCalledOnce()
  })

  it('shows no Retry or reason unless the document failed', () => {
    render(<DocumentPipeline status="reading" failureReason="old" onRetry={vi.fn()} onUploadAgain={vi.fn()} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText('old')).toBeNull()
  })
})
