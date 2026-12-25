import { render, screen } from '@testing-library/react'
import { Pencil } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { StatusLabel, type Tone } from './StatusLabel'

// Each semantic tone and the lucide class of its default icon (lucide names every svg
// `lucide-<icon>`, aliases included), so a test can tell the shapes apart.
const SEMANTIC: [Tone, string][] = [
  ['ai', 'lucide-circle-dashed'],
  ['human', 'lucide-circle-check'],
  ['caution', 'lucide-triangle-alert'],
  ['risk', 'lucide-octagon-alert'],
  ['info', 'lucide-loader-circle'],
  ['neutral', 'lucide-circle'],
]

describe('StatusLabel', () => {
  it.each(SEMANTIC)('%s renders its class and one hidden icon before the words', (tone, iconClass) => {
    const { container } = render(<StatusLabel tone={tone}>Word</StatusLabel>)
    const label = screen.getByText('Word')
    expect(label.className).toBe(`status-label status-label--${tone}`)
    const icons = label.querySelectorAll('svg')
    expect(icons).toHaveLength(1)
    expect(label.firstChild).toBe(icons[0])
    expect(icons[0]).toHaveClass('status-label__icon', iconClass)
    expect(icons[0]).toHaveAttribute('aria-hidden', 'true')
    expect(icons[0]).toHaveAttribute('focusable', 'false')
    expect(container).toHaveTextContent(/^Word$/)
  })

  it('lets an icon prop override the default', () => {
    const { container } = render(
      <StatusLabel tone="human" icon={Pencil}>
        Corrected
      </StatusLabel>,
    )
    const icon = container.querySelector('svg')
    expect(icon).toHaveClass('status-label__icon', 'lucide-pencil')
    expect(icon).not.toHaveClass('lucide-circle-check')
    expect(container.querySelectorAll('svg')).toHaveLength(1)
  })

  it('draws no icon when icon is null', () => {
    const { container } = render(
      <StatusLabel tone="neutral" icon={null}>
        Open
      </StatusLabel>,
    )
    expect(screen.getByText('Open')).toHaveClass('status-label--neutral')
    expect(container.querySelector('svg')).toBeNull()
  })
})
