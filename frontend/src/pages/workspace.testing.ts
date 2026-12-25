// For tests only: what every tab test's fake backend needs from the patient workspace
// around the tab. The workspace loads its patient for the heading and shows Page not
// found on a 404, so a fake that does not answer that call hides the tab under test.
import type { Patient } from '../api/client'

/** Patient 5, the one every tab test opens. */
export const TEST_PATIENT: Patient = {
  id: 5,
  mrn: 'SYN-00412',
  full_name: 'Daniel Reyes',
  date_of_birth: '1968-03-02',
  age: 58,
  sex: 'male',
  waiting_count: 0,
  open_conflict_count: 0,
  failed_document_count: 0,
  reading_document_count: 0,
  open_concern_count: 0,
  summary_status: 'none',
}

/** The answer to the workspace heading's `GET /api/patients/5`, or undefined for any
 * other URL, which the fake backend answers itself:
 *
 *     const heading = answerWorkspace(url)
 *     if (heading) return heading
 */
export function answerWorkspace(url: string, patient: Patient | Response = TEST_PATIENT): Response | undefined {
  if (url !== `/api/patients/${TEST_PATIENT.id}`) return undefined
  return patient instanceof Response ? patient : Response.json(patient)
}
