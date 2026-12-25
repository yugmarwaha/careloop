import { Cake, IdCard, UserRound, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { Patient } from '../api/client'
import { formatDate } from '../format'
import { useText } from '../preferences/context'
import { AllergyBand, type AllergyState } from './AllergyBand'
import { PageHeading } from './PageHeading'
import { Tip } from './Tip'
import './PatientHeader.css'

export interface PatientHeaderProps {
  patientId: number
  /** Null while the patient loads, or when only the heading failed: the heading then
   * says "Patient" and shows no details or allergies. */
  patient: Patient | null
  /** The patient's allergies, for the line under the name. */
  allergies: AllergyState
  /** Loads the allergies again, from the allergy line's **Try again**. */
  onRetryAllergies: () => void
  /** The open tab's path segment, such as `facts`. On the Facts tab the allergy line
   * does not link to it. */
  openTab?: string
  /** The browser tab's title, such as "Facts – Daniel Reyes". */
  documentTitle: string
}

/** The EHR-style patient banner across every workspace tab (records
 * `sbhargava24/023`, `ymarwaha/034`), as one compact white card: a small breadcrumb, the
 * name as the page's one `<h1>`, the identity as chips in the order NIST and NHS guidance
 * set (born with age, sex, MRN), and the allergy pill, which is always present, on the
 * same line where it fits and on a second one where it does not. Each chip's label is an icon whose word shows in a tip on hover; the word is
 * also the chip's hidden text, so a screen reader hears "Born 2 Mar 1968 (58 y)".
 *
 * What waits on the patient is counted on the tabs only (`PatientWorkspace`), not here
 * too. A Failed document is also said in a `role="status"` line that is on the page
 * from the start and whose words do not change with the tab, so a failure found by a
 * reload is announced once (decisions `ymarwaha/023`, `ymarwaha/026`). */
export function PatientHeader({
  patientId, patient, allergies, onRetryAllergies, openTab, documentTitle,
}: PatientHeaderProps) {
  const failed = patient?.failed_document_count ?? 0
  return (
    <header className="patient-header">
      <span className="patient-header__avatar" aria-hidden="true">
        {patient ? initials(patient.full_name) : ''}
      </span>
      <PageHeading
        title={patient?.full_name ?? 'Patient'}
        documentTitle={documentTitle}
        subtitle={patient && <Identity patient={patient} />}
        breadcrumb={
          <>
            <Link to="/patients">Patients</Link>
            {patient && ` / ${patient.full_name}`}
          </>
        }
      />
      {patient && (
        <AllergyBand
          allergies={allergies}
          onRetry={onRetryAllergies}
          unreadDocuments={{ failed, reading: patient.reading_document_count }}
          reviewHref={openTab === 'facts' ? undefined : `/patients/${patientId}/facts`}
        />
      )}
      <p className="visually-hidden" role="status">
        {failed > 0 &&
          `${failed === 1 ? '1 document' : `${failed} documents`} could not be read. ` +
            'The reasons and Retry are on the Documents tab.'}
      </p>
    </header>
  )
}

/** "Born 2 Mar 1968 (58 y)  Sex Male  MRN SYN-00412" as three chips, leaving out what is
 * not known. The age and sex are the strongest words; the birth date and MRN are in
 * mono, as identifiers to read character by character. */
function Identity({ patient }: { patient: Patient }) {
  const text = useText()
  const age = patient.age !== null ? <strong className="patient-header__strong">{text.age(patient.age)}</strong> : null
  return (
    <span className="patient-header__identity">
      {patient.date_of_birth ? (
        <Chip icon={Cake} label="Born">
          <span className="mono">{formatDate(patient.date_of_birth)}</span>
          {age && <> ({age})</>}
        </Chip>
      ) : (
        age && <Chip icon={Cake} label="Age">{age}</Chip>
      )}
      {patient.sex && (
        <Chip icon={UserRound} label="Sex">
          <strong className="patient-header__strong">{text.sex[patient.sex]}</strong>
        </Chip>
      )}
      <Chip icon={IdCard} label="MRN">
        <span className="mono">{patient.mrn}</span>
      </Chip>
    </span>
  )
}

/** One identity field: its icon, its label as a naming tip, then the value. */
function Chip({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <span className="patient-header__chip has-tip">
      <Icon className="patient-header__chip-icon" aria-hidden="true" focusable="false" size={14} />
      <Tip placement="start" names>{label}</Tip> <span>{children}</span>{' '}
    </span>
  )
}

/** "Khalilah Sirena Feest" -> "KF": the first and last name's first letters. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}
