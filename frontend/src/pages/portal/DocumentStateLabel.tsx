import type { PortalDocumentState } from '../../api/client'
import { StatusLabel, type Tone } from '../../components'
import { DOCUMENT_STATES } from './words'

const TONES: Record<PortalDocumentState, Tone> = {
  being_read: 'info',
  ready: 'neutral',
  checking: 'caution',
}

/** A document's state in words, with its own glyph: "Being read", "Ready" or "Your
 * clinic is checking this file" (never "Failed", which would worry a patient about a
 * file the clinic fixes). */
export function DocumentStateLabel({ state }: { state: PortalDocumentState }) {
  return <StatusLabel tone={TONES[state]}>{DOCUMENT_STATES[state]}</StatusLabel>
}
