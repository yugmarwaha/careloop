// What waits on a patient, in words and tones: one place for the patient list's
// cells, the workspace's work strip and its tab badges, so all three say the same
// thing in the same colour (decision `ymarwaha/026`). The words come from the
// messages for the chosen language (`../preferences`), which callers pass in from
// `useText()`, so these stay plain functions.
import type { Patient, SummaryState } from '../api/client'
import type { Messages } from '../preferences/context'
import type { WorkKind } from '../preferences/messages'
import type { Tone } from './StatusLabel'

/** Each summary status's tone. Up to date is human, since the summary is written only
 * from clinician-reviewed facts; Out of date and a failed attempt ask for a look;
 * Writing… is system activity. */
const SUMMARY_TONES: Record<SummaryState, Tone> = {
  ready: 'human',
  out_of_date: 'caution',
  generating: 'info',
  failed: 'caution',
  none: 'neutral',
}

/** A summary status in words, with the tone that repeats it. */
export function summaryLabel(state: SummaryState, text: Messages): { words: string; tone: Tone } {
  return { words: text.summary[state], tone: SUMMARY_TONES[state] }
}

/** One count that waits on someone. */
export interface WorkCount {
  /** Which count it is; also the React key. */
  kind: WorkKind
  /** The workspace tab where the work is done, as its path segment. */
  tab: 'facts' | 'conflicts' | 'documents'
  /** The short name over the count, such as "Facts to review", in the chosen language. */
  term: string
  count: number
  /** What the count counts, after the number: "to review", "open", "failed". */
  unit: string
  /** The count in words, such as "4 to review"; "0" when there is none. */
  words: string
  /** The count's tone, or null for zero, which is shown quiet, with no pill. */
  tone: Tone | null
}

/** A patient's four counts, in the order of the workflow: facts the model proposed
 * (ai), open conflicts (caution), documents that failed to read (caution, since the file
 * is saved and Retry works: decision `ymarwaha/020`), and the patient's open concerns
 * from the portal (caution: someone waits for an answer, answered on the Documents tab). A count is never red: red is only
 * for an allergy or a high-risk conflict itself (proposal section 10), and an open count
 * mixes high-risk conflicts with missing details and the model's guesses. */
export function workCounts(patient: Patient, text: Messages): WorkCount[] {
  const item = (kind: WorkCount['kind'], tab: WorkCount['tab'], count: number, tone: Tone): WorkCount => {
    const { term, unit } = text.work[kind]
    return {
      kind, tab, term, count, unit: unit(count),
      words: count > 0 ? `${count} ${unit(count)}` : '0',
      tone: count > 0 ? tone : null,
    }
  }
  return [
    item('facts', 'facts', patient.waiting_count, 'ai'),
    item('conflicts', 'conflicts', patient.open_conflict_count, 'caution'),
    item('failed', 'documents', patient.failed_document_count, 'caution'),
    item('concerns', 'documents', patient.open_concern_count, 'caution'),
  ]
}

/** "3 documents could not be read and 1 is still being read", or null when every
 * document was read. Said wherever an unread document could change what is shown. */
export function unreadWords({ failed, reading }: { failed: number; reading: number }): string | null {
  const documents = (count: number) => (count === 1 ? '1 document' : `${count} documents`)
  const isBeingRead = (count: number) => (count === 1 ? 'is still being read' : 'are still being read')
  if (failed > 0 && reading > 0) return `${documents(failed)} could not be read and ${reading} ${isBeingRead(reading)}`
  if (failed > 0) return `${documents(failed)} could not be read`
  if (reading > 0) return `${documents(reading)} ${isBeingRead(reading)}`
  return null
}
