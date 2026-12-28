import type { Patient, ReviewFact } from '../api/client'
import { useOutletContext } from 'react-router'

/** What every tab of the patient workspace gets from `PatientWorkspace`. */
export interface WorkspaceContext {
  patientId: number
  facts?: ReviewFact[]
  patient?: Patient | null
  /** Loads the heading's patient again, for a tab that just changed what it counts,
   * such as an upload or a Retry changing the Failed documents. */
  reloadPatient: () => void
}

/** The patient's id, for a screen inside the workspace. */
export function usePatientId(): number {
  return useOutletContext<WorkspaceContext>().patientId
}

/** `reloadPatient`, for a screen inside the workspace. */
export function useReloadPatient(): () => void {
  return useOutletContext<WorkspaceContext>().reloadPatient
}

const emptyFacts: ReviewFact[] = []

/** Reuse the chart's facts request for staff citations. */
export function useChartEvidence(): ReviewFact[] {
  return useOutletContext<WorkspaceContext>().facts ?? emptyFacts
}
