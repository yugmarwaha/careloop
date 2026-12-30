import type { Patient, ReviewFact } from '../api/client'
import { useOutletContext } from 'react-router'

/** What every tab of the patient workspace gets from `PatientWorkspace`. */
export interface WorkspaceContext {
  patientId: number
  facts?: ReviewFact[]
  /** False until the chart's facts first load or fail, and after a fact decision until
   * they load again. */
  factsReady?: boolean
  patient?: Patient | null
  /** False until the patient loads or fails to. */
  headingReady?: boolean
  /** Loads the heading's patient again, for a tab that just changed what it counts,
   * such as an upload or a Retry changing the Failed documents. */
  reloadPatient: () => void
  /** `reloadPatient` after a fact was decided, which also drops the chart's evidence
   * until it loads again. */
  factDecided?: () => void
}

/** The patient's id, for a screen inside the workspace. */
export function usePatientId(): number {
  return useOutletContext<WorkspaceContext>().patientId
}

/** `reloadPatient`, for a screen inside the workspace. */
export function useReloadPatient(): () => void {
  return useOutletContext<WorkspaceContext>().reloadPatient
}

/** For the screen that decides facts: reloads the heading and drops evidence the
 * decision may have changed. */
export function useFactDecided(): () => void {
  const { factDecided, reloadPatient } = useOutletContext<WorkspaceContext>()
  return factDecided ?? reloadPatient
}

/** Whether the chart's facts are in. A tab whose layout depends on them waits, rather
 * than drawing itself twice. */
export function useEvidenceReady(): boolean {
  return useOutletContext<WorkspaceContext>().factsReady ?? true
}

const emptyFacts: ReviewFact[] = []

/** Reuse the chart's facts request for staff citations. */
export function useChartEvidence(): ReviewFact[] {
  return useOutletContext<WorkspaceContext>().facts ?? emptyFacts
}
