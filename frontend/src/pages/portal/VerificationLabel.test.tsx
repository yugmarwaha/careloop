import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { portalItem } from './portal.testing'
import { VerificationLabel } from './VerificationLabel'

describe('VerificationLabel', () => {
  it('names the clinician and the day for a verified item', () => {
    const { container } = render(<VerificationLabel item={portalItem()} />)

    expect(screen.getByText('Verified by clinician')).toBeInTheDocument()
    expect(screen.getByText('Dr. Priya Nair, 3 Dec 2026')).toBeInTheDocument()
    expect(container.querySelector('.status-label--human')).not.toBeNull()
    expect(screen.queryByText(/corrected/)).toBeNull()
  })

  it('says when the clinician corrected what the computer read', () => {
    render(<VerificationLabel item={portalItem({ corrected: true })} />)

    expect(screen.getByText('Your clinician corrected what the computer read.')).toBeInTheDocument()
  })

  it('explains an item no clinician has checked, with its own colour and glyph', () => {
    const { container } = render(
      <VerificationLabel item={portalItem({ verification: 'not_yet_verified', verified_by_name: null, verified_at: null })} />,
    )

    expect(screen.getByText('Not yet verified')).toBeInTheDocument()
    expect(
      screen.getByText('Read from your document by computer. Your clinician has not checked it yet.'),
    ).toBeInTheDocument()
    expect(container.querySelector('.status-label--ai')).not.toBeNull()
    expect(container.querySelector('.status-label--human')).toBeNull()
  })

  it('shows markup in a reviewer name as text', () => {
    render(<VerificationLabel item={portalItem({ verified_by_name: '<b>Dr. Nair</b>' })} />)

    expect(screen.getByText('<b>Dr. Nair</b>, 3 Dec 2026')).toBeInTheDocument()
  })
})
