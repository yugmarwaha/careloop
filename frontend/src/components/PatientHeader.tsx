import { useContext } from 'react'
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
  allergies: AllergyState
  onRetryAllergies: () => void
  openTab?: string
  documentTitle: string
}

export function PatientHeader({
  patientId, patient, allergies, onRetryAllergies, openTab, documentTitle,
}: PatientHeaderProps) {
  const { origin } = useContext(SavedContext)
  const back = origin === 'all' ? 'Back to all patients' : origin === 'saved' ? 'Back to saved charts' : 'Back to worklist'
  const failed = patient?.failed_document_count ?? 0
  return (
    <header className="patient-header">
      <div className="patient-header__name">
        <Link className="patient-header__back" to={origin ? '/patients?view=' + origin : '/patients'}
          aria-label={back} title={back}>
          <ArrowLeft size={17} aria-hidden="true" />
        </Link>
        {patient && <span className="patient-header__avatar" aria-hidden="true">{initials(patient.full_name)}</span>}
        <PageHeading title={patient?.full_name ?? 'Patient'} documentTitle={documentTitle} />
        {patient && <SavePatient id={patient.id} name={patient.full_name} />}
      </div>
      {patient && <>
        <Identity patient={patient} />
        <AllergyBand
          allergies={allergies}
          onRetry={onRetryAllergies}
          unreadDocuments={{ failed, reading: patient.reading_document_count }}
          reviewHref={openTab === 'facts' ? undefined : `/patients/${patientId}/facts`}
        />
      </>}
      <p className="visually-hidden" role="status">
        {failed > 0 &&
          `${failed === 1 ? '1 document' : `${failed} documents`} could not be read. ` +
            'The reasons and Retry are on the Documents tab.'}
      </p>
    </header>
  )
}

function Identity({ patient }: { patient: Patient }) {
  const text = useText()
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
