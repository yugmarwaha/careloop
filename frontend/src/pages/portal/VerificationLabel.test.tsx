import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { portalItem } from './portal.testing'
import { VerificationLabel } from './VerificationLabel'

describe('VerificationLabel', () => {
  it('says when the clinician corrected what the computer read', () => {
    render(<VerificationLabel item={portalItem({ corrected: true })} />)

    expect(screen.getByText('Your clinician corrected what the computer read.')).toBeInTheDocument()
  })
})
