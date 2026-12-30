import { useContext, useLayoutEffect, useRef } from 'react'
import { SavedContext } from '../savedContext'
import { SavePatient } from '../SavedPatients'
import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router'
import type { Patient } from '../api/client'
import { formatDate, initials } from '../format'
import { useText } from '../preferences/context'
import { AllergyBand, type AllergyState } from './AllergyBand'
import { PageHeading } from './PageHeading'
import './PatientHeader.css'

export interface PatientHeaderProps {
  patientId: number
  patient: Patient | null
  /** The patient is on its way: the header holds the room its details will take. */
  loading?: boolean
  allergies: AllergyState
  onRetryAllergies: () => void
  openTab?: string
  documentTitle: string
}

export function PatientHeader({
  patientId, patient, loading = false, allergies, onRetryAllergies, openTab, documentTitle,
}: PatientHeaderProps) {
  const { origin } = useContext(SavedContext)
  const back = origin === 'all' ? 'Back to all patients' : origin === 'saved' ? 'Back to saved charts' : 'Back to worklist'
  const band = useRef<HTMLDivElement>(null)
  const settled = useRef(0)
  // While the allergies load again, the band keeps the height it had, so the tabs and the
  // page under them stay still.
  useLayoutEffect(() => {
    const element = band.current
    if (!element) return
    if (allergies.state === 'loading') element.style.minHeight = `${settled.current}px`
    else {
      element.style.minHeight = ''
      settled.current = element.offsetHeight
    }
  })
  const failed = patient?.failed_document_count ?? 0
  return (
    <header className="patient-header">
      <div className="patient-header__name">
        <Link className="patient-header__back" to={origin ? '/patients?view=' + origin : '/patients'}
          aria-label={back} title={back}>
          <ArrowLeft size={17} aria-hidden="true" />
        </Link>
        <span className="patient-header__avatar" aria-hidden="true">{patient && initials(patient.full_name)}</span>
        <PageHeading title={patient?.full_name ?? 'Patient'} documentTitle={documentTitle} />
        {patient && <SavePatient id={patient.id} name={patient.full_name} />}
      </div>
      {(patient || loading) && <>
        <Identity patient={patient} />
        <div ref={band} className="patient-header__allergies">
          <AllergyBand
            allergies={patient ? allergies : { state: 'loading' }}
            onRetry={onRetryAllergies}
            unreadDocuments={{ failed, reading: patient?.reading_document_count ?? 0 }}
            reviewHref={`/patients/${patientId}/facts`}
            reviewing={openTab === 'facts'}
          />
        </div>
      </>}
      <p className="visually-hidden" role="status">
        {failed > 0 &&
          `${failed === 1 ? '1 document' : `${failed} documents`} could not be read. ` +
            'The reasons and Retry are on the Documents tab.'}
      </p>
    </header>
  )
}

/** Drawn empty and hidden while the patient loads, to hold its place. */
function Identity({ patient }: { patient: Patient | null }) {
  const text = useText()
  if (!patient) {
    return (
      <div className="patient-header__identity patient-header__identity--waiting" aria-hidden="true">
        <dl><dt>&nbsp;</dt><dd>&nbsp;</dd></dl>
      </div>
    )
  }
  const age = patient.age !== null ? text.age(patient.age) : null
  return (
    <dl className="patient-header__identity">
      <div>
        <dt>Date of birth</dt>
        <dd>{patient.date_of_birth ? formatDate(patient.date_of_birth) : 'Not provided'}{age && <span> ({age})</span>}</dd>
      </div>
      <div><dt>Sex</dt><dd>{patient.sex ? text.sex[patient.sex] : 'Not provided'}</dd></div>
      <div><dt>MRN</dt><dd className="mono">{patient.mrn}</dd></div>
    </dl>
  )
}
