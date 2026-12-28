import { Check, Clock, FileUp, LoaderCircle, RotateCcw, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { DocumentStatus } from '../api/client'
import { Button } from './Button'
import { StatusLabel, type Tone } from './StatusLabel'

export interface DocumentPipelineProps {
  compact?: boolean
  status: DocumentStatus
  /** Shown as "Done · N facts" once the document is read. Leave out to show just "Done". */
  factCount?: number
  /** Plain words for why the read failed. Shown only when `status` is `failed`. */
  failureReason?: string | null
  /** Names the document for screen readers: "Retry lab_report.pdf". */
  filename?: string
  /** Shows Retry when `status` is `failed`. The screen owns the request. */
  onRetry?: () => void
  /** True while the retry request is in flight: the button is disabled and reads "Retrying…". */
  retrying?: boolean
  /** Why the last retry failed, announced at once beside the button. */
  retryError?: string | null
  /** Shows **Upload a new copy** beside Retry when `status` is `failed`, for a file that
   * no Retry can read (a damaged PDF, a photo too blurred to transcribe). The screen
   * decides what it does: the Documents tab takes the user to its upload form. */
  onUploadAgain?: () => void
}

// The list is the same for every document: the last step is Done or Failed, whichever
// the read ended in, and stays "Done" while the read is still ahead.
const POSITION: Record<DocumentStatus, number> = { queued: 0, reading: 1, done: 2, failed: 2 }

function factsText(count: number): string {
  return `${count} ${count === 1 ? 'fact' : 'facts'}`
}

interface Step {
  name: string
  tone: Tone
  icon: LucideIcon
  text: string
}

/** Where a document is in being read: Queued, Reading, then Done or Failed, as an
 * ordered list with the current step marked (`aria-current="step"`). On screen it is
 * one `StatusLabel` badge for the current step, such as "Done · 2 facts"; the other
 * steps are visually hidden, so a screen reader still hears all three in order and
 * which one the document is at. The shapes differ as well as the tones: a clock for
 * Queued, a turning loader for Reading, a check for Done, a triangle for Failed.
 *
 * Done is neutral grey, not green, because reading is not confirming; Failed is
 * caution, not an error, because the file is saved and Retry can read it again. A
 * failure's reason goes under the badge as an alert, so it is announced when a
 * document fails, with Retry (and Upload a new copy, if the screen offers one) under
 * it. Progress itself adds no live region: the screen that polls announces it. */
export function DocumentPipeline({
  status,
  compact,
  factCount,
  failureReason,
  filename,
  onRetry,
  retrying = false,
  retryError,
  onUploadAgain,
}: DocumentPipelineProps) {
  const at = POSITION[status]
  const last: Step =
    status === 'failed'
      ? { name: 'failed', tone: 'caution', icon: TriangleAlert, text: 'Failed' }
      : {
          name: 'done',
          tone: 'neutral',
          icon: Check,
          text: status === 'done' && factCount !== undefined ? `Done · ${factsText(factCount)}` : 'Done',
        }
  const steps: Step[] = [
    { name: 'queued', tone: 'neutral', icon: Clock, text: 'Queued' },
    { name: 'reading', tone: 'info', icon: LoaderCircle, text: 'Reading' },
    last,
  ]
  if (compact) {
    const step = steps[at]
    return <StatusLabel tone={step.tone} icon={step.icon}>{step.text}</StatusLabel>
  }
  return (
    <div className={`pipeline pipeline--${status}`}>
      <ol className="pipeline__steps">
        {steps.map((step, index) => {
          const state = index < at ? 'complete' : index === at ? 'current' : 'upcoming'
          return state === 'current' ? (
            <li key={step.name} className="pipeline__step" aria-current="step">
              <StatusLabel tone={step.tone} icon={step.icon}>
                {step.text}
              </StatusLabel>
            </li>
          ) : (
            <li key={step.name} className={`pipeline__step pipeline__step--${state} visually-hidden`}>
              {step.text}
            </li>
          )
        })}
      </ol>
      {status === 'failed' && (failureReason || onRetry || onUploadAgain || retryError) && (
        <div className="pipeline__failure">
          {failureReason && (
            <p className="pipeline__reason" role="alert">
              {failureReason}
            </p>
          )}
          {(onRetry || onUploadAgain) && (
            <div className="pipeline__actions">
              {onRetry && (
                <Button
                  size="small"
                  icon={RotateCcw}
                  onClick={onRetry}
                  disabled={retrying}
                  aria-label={filename ? `Retry ${filename}` : undefined}
                >
                  {retrying ? 'Retrying…' : 'Retry'}
                </Button>
              )}
              {onUploadAgain && (
                <Button
                  size="small"
                  variant="quiet"
                  icon={FileUp}
                  onClick={onUploadAgain}
                  aria-label={filename ? `Upload a new copy of ${filename}` : undefined}
                >
                  Upload a new copy
                </Button>
              )}
            </div>
          )}
          {retryError && (
            <p className="pipeline__error" role="alert">
              {retryError}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
