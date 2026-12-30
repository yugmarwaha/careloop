import { ClipboardList, FileText, FlaskConical, Hospital } from 'lucide-react'
import type { DocumentType } from '../../api/client'

const icons = {
  prescription: ClipboardList,
  lab_report: FlaskConical,
  discharge_summary: Hospital,
  unknown: FileText,
}

export function PortalDocumentIcon({ type, size }: { type: DocumentType; size: number }) {
  const Icon = icons[type]
  return <Icon size={size} aria-hidden="true" />
}
