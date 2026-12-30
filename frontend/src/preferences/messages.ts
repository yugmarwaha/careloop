import type { Role, Sex, SummaryState } from '../api/client'

/** The counts a sentence about open work is built from. */
export interface OpenWork {
  facts: number
  conflicts: number
  failed: number
  reading: number
}

/** The kinds of work waiting on a patient (`components/patientWork.ts`). `concerns` are the
 * patient's own "Something looks wrong" messages from the portal. */
export type WorkKind = 'facts' | 'conflicts' | 'failed' | 'concerns'

/** The kinds of work `pages/worklist.ts` counts across the list. */
export type Lane = 'all' | 'facts' | 'conflicts' | 'failed' | 'reading'

/** A count's words: the short name over it ("Facts to review") and what follows the
 * number ("to review", "open"), which agrees with the number in some languages. */
interface WorkWords {
  term: string
  unit: (count: number) => string
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

const enWork: Record<WorkKind, WorkWords> = {
  facts: { term: 'Facts to review', unit: () => 'to review' },
  conflicts: { term: 'Possible conflicts', unit: () => 'open' },
  failed: { term: 'Failed documents', unit: () => 'failed' },
  concerns: { term: 'Patient concerns', unit: () => 'open' },
}

/** Every word the interface says, in English. A screen reads its words with `useText()`
 * instead of writing them inline, so a language is one more object of this shape.
 *
 * Only the interface is translated. What the clinic wrote (patient names, medicines,
 * doses, quotes from documents, results, notes) is shown as written, in every language:
 * a translated dose is a new clinical claim nobody verified (decision sbhargava24/032).
 *
 * Screens move here one at a time; a screen not yet moved still says its words in
 * English whatever the language. */
const en = {
  skipLink: 'Skip to main content',
  mainNav: 'Main',
  navPatients: 'Patients',
  rounds: {
    worklist: 'Worklist',
    saved: 'Saved',
    save: 'Save',
    heading: 'Patient worklist',
    savedTitle: 'Saved charts',
    directory: 'All patients',
    adding: 'Adding…',
    close: 'Close',
    any: 'Any time',
    today: 'Today',
    yesterday: 'Yesterday',
    newest: 'Latest first',
    oldest: 'Oldest first',
    az: 'Name A–Z',
    za: 'Name Z–A',
    received: 'Received',
    sort: 'Sort by',
    review: 'Review chart',
    latest: 'Latest',
    prior: 'Prior',
    source: 'Source',
    noSaved: 'No saved charts',
    synthetic: 'Synthetic data',
    add: 'Add patient',
    details: 'Show details for',
    all: 'All',
    facts: 'Fact review',
    clear: 'Clear filters',
    missing: 'No documents',
    uploaded: 'Uploaded',
  },
  workRail: {
    concerns: 'Concerns', failed: 'Uploads', reading: 'Reading', facts: 'Facts', conflicts: 'Conflicts',
  },
  navUsers: 'Users',
  patientPortal: 'Patient portal',
  clinicalWorkspace: 'Clinical workspace',
  administration: 'Administration',
  accountMenu: 'Account menu',
  // The button that widens the rail to show each link's words, or narrows it to icons.
  // One name in both states: aria-expanded says which (decision ymarwaha/032).
  railToggle: 'Sidebar',
  // The handle on the rail's right edge that sets its width (decision ymarwaha/035), and
  // the value it announces while the rail is icons only.
  railResize: 'Resize sidebar',
  railResizeCollapsed: 'Collapsed to icons',
  clearSearch: 'Clear search',
  // The patient portal's rail.
  navHome: 'Home',
  navMyHealth: 'My health',
  navDocuments: 'Documents',
  navHistory: 'History',
  navMessages: 'Messages',
  // Every role's own account page.
  navAccount: 'My account',
  logOut: 'Log out',
  signedIn: 'Signed in',
  dismissNotification: 'Dismiss notification',
  signedInAs: 'Signed in as',
  roles: { nurse: 'Nurse', clinician: 'Clinician', admin: 'Admin', patient: 'Patient' } as Record<Role, string>,
  account: {
    change: 'Change password',
    current: 'Current password',
    next: 'New password',
    again: 'Confirm new password',
    show: (label: string) => 'Show ' + label.toLowerCase(),
    hide: (label: string) => 'Hide ' + label.toLowerCase(),
    hint: (min: number) => `At least ${min} characters.`,
    sessions: 'This signs you out of other browsers.',
    changing: 'Changing…',
    changed: 'Your password is changed.',
    missing: 'Write your current password.',
    tooShort: (min: number) => `Your new password needs at least ${min} characters.`,
    mismatch: 'The two new passwords do not match.',
    incorrect: 'Your current password is not right.',
    reused: 'Your new password is the same as your current one.',
    tooLong: 'Your new password can have at most 1,024 characters.',
  },
  language: 'Language',
  appearance: 'Appearance',
  themes: { light: 'Light', dark: 'Dark' } as Record<'light' | 'dark', string>,

  // Shared by every screen.
  tryAgain: 'Try again',
  required: ' (required)',
  cancel: 'Cancel',
  notKnown: 'Not known',
  sex: { female: 'Female', male: 'Male', other: 'Other' } as Record<Sex, string>,
  age: (years: number) => `${years} y`,
  summary: {
    ready: 'Up to date',
    out_of_date: 'Out of date',
    generating: 'Writing…',
    failed: 'Failed',
    none: 'None yet',
  } as Record<SummaryState, string>,
  work: enWork,

  patientList: {
    assigned: 'Patients assigned to you.',
    /** The one visible line under the heading (decision ymarwaha/036). */
    assignedCount: (count: number) => `${plural(count, '1 patient', `${count} patients`)} assigned to you`,
    /** The search field's name and placeholder, and what shows when nothing matches. */
    search: 'Search by name or MRN',
    noWork: 'No pending work in this queue.',
    noMatch: 'No patient matches.',
    /** In the Needs attention cell of a patient with no work. */
    nothingWaiting: 'Nothing waiting',
    /** One kind of work with its count, as a pill says it and a tip shows it. */
    need: {
      facts: (count: number) => `${count} ${plural(count, 'fact', 'facts')} to review`,
      conflicts: (count: number) => `${count} possible ${plural(count, 'conflict', 'conflicts')}`,
      failed: (count: number) => `${count} failed ${plural(count, 'document', 'documents')}`,
      concerns: (count: number) => `${count} open patient ${plural(count, 'concern', 'concerns')}`,
    } as Record<WorkKind, (count: number) => string>,
    caption: 'Patients assigned to you',
    loading: 'Loading patients',
    emptyTitle: 'No patients yet',
    emptyText: 'No patients are assigned to you yet. Create one, or ask an admin for access.',
    create: 'Create patient',
    added: (name: string) => `${name} is added and assigned to you.`,
    /** The Failed link's whole name, for screen readers: "1 failed document for Ravi Shah". */
    failedFor: (count: number, name: string) => `${count} failed ${plural(count, 'document', 'documents')} for ${name}`,
    columns: {
      name: { label: 'Patient' },
      needs: { label: 'Needs attention' },
      summary: { label: 'Summary' },
    },
    /** Under the heading: "59 facts to review and 6 possible conflicts are open. 1 document
     * could not be read." Failed and unread documents are named too, since no facts to
     * review means little while some are unread; only when every count is zero is
     * nothing waiting. */
    openWork: ({ facts, conflicts, failed, reading }: OpenWork) => {
      const documents = (count: number) => plural(count, '1 document', `${count} documents`)
      const parts: string[] = []
      if (facts > 0) parts.push(`${facts} ${plural(facts, 'fact', 'facts')} to review`)
      if (conflicts > 0) parts.push(`${conflicts} possible ${plural(conflicts, 'conflict', 'conflicts')}`)
      const sentences: string[] = []
      if (parts.length > 0) sentences.push(`${parts.join(' and ')} ${facts + conflicts === 1 ? 'is' : 'are'} open.`)
      if (failed > 0) sentences.push(`${documents(failed)} could not be read.`)
      if (reading > 0) sentences.push(`${documents(reading)} ${plural(reading, 'is', 'are')} still being read.`)
      return sentences.length > 0 ? sentences.join(' ') : 'Nothing is waiting for review.'
    },
    lanes: { label: 'Show patients' },
    form: {
      mrn: 'MRN',
      fullName: 'Full name',
      dateOfBirth: 'Date of birth',
      sex: 'Sex',
      enterMrn: 'Enter the MRN.',
      enterName: 'Enter the full name.',
    },
  },
}

export type Messages = typeof en

const esWork: Record<WorkKind, WorkWords> = {
  facts: { term: 'Datos por revisar', unit: () => 'por revisar' },
  conflicts: { term: 'Posibles conflictos', unit: (count) => plural(count, 'abierto', 'abiertos') },
  failed: { term: 'Documentos fallidos', unit: (count) => plural(count, 'fallido', 'fallidos') },
  concerns: { term: 'Inquietudes del paciente', unit: (count) => plural(count, 'abierta', 'abiertas') },
}

const es: Messages = {
  skipLink: 'Saltar al contenido principal',
  mainNav: 'Principal',
  navPatients: 'Pacientes',
  rounds: {
    worklist: 'Tareas',
    saved: 'Guardados',
    save: 'Guardar',
    heading: 'Tareas de pacientes',
    savedTitle: 'Historias guardadas',
    directory: 'Todos los pacientes',
    adding: 'Añadiendo…',
    close: 'Cerrar',
    any: 'Cualquier fecha',
    today: 'Hoy',
    yesterday: 'Ayer',
    newest: 'Más reciente',
    oldest: 'Más antiguo',
    az: 'Nombre A–Z',
    za: 'Nombre Z–A',
    received: 'Recibido',
    sort: 'Ordenar por',
    review: 'Revisar historia',
    latest: 'Último',
    prior: 'Anterior',
    source: 'Fuente',
    noSaved: 'Sin historias guardadas',
    synthetic: 'Datos sintéticos',
    add: 'Añadir paciente',
    details: 'Ver detalles de',
    all: 'Todos',
    facts: 'Revisar datos',
    clear: 'Quitar filtros',
    missing: 'Sin documentos',
    uploaded: 'Cargado',
  },
  workRail: {
    concerns: 'Inquietudes', failed: 'Cargas', reading: 'Leyendo', facts: 'Datos', conflicts: 'Conflictos',
  },
  navUsers: 'Usuarios',
  patientPortal: 'Portal del paciente',
  clinicalWorkspace: 'Área clínica',
  administration: 'Administración',
  accountMenu: 'Menú de cuenta',
  railToggle: 'Barra lateral',
  railResize: 'Cambiar el ancho de la barra lateral',
  railResizeCollapsed: 'Reducida a iconos',
  clearSearch: 'Borrar búsqueda',
  navHome: 'Inicio',
  navMyHealth: 'Mi salud',
  navDocuments: 'Documentos',
  navHistory: 'Historial',
  navMessages: 'Mensajes',
  navAccount: 'Mi cuenta',
  logOut: 'Cerrar sesión',
  signedIn: 'Sesión iniciada',
  dismissNotification: 'Cerrar notificación',
  signedInAs: 'Sesión iniciada como',
  roles: { nurse: 'Enfermería', clinician: 'Médico', admin: 'Administración', patient: 'Paciente' },
  account: {
    change: 'Cambiar contraseña',
    current: 'Contraseña actual',
    next: 'Contraseña nueva',
    again: 'Confirmar contraseña nueva',
    show: (label) => 'Mostrar ' + label.toLowerCase(),
    hide: (label) => 'Ocultar ' + label.toLowerCase(),
    hint: (min) => `Al menos ${min} caracteres.`,
    sessions: 'Esto cerrará tu sesión en otros navegadores.',
    changing: 'Cambiando…',
    changed: 'Se cambió tu contraseña.',
    missing: 'Escribe tu contraseña actual.',
    tooShort: (min) => `La contraseña nueva debe tener al menos ${min} caracteres.`,
    mismatch: 'Las contraseñas nuevas no coinciden.',
    incorrect: 'Tu contraseña actual es incorrecta.',
    reused: 'La contraseña nueva es igual a la actual.',
    tooLong: 'La contraseña nueva puede tener como máximo 1024 caracteres.',
  },
  language: 'Idioma',
  appearance: 'Apariencia',
  themes: { light: 'Claro', dark: 'Oscuro' },

  tryAgain: 'Reintentar',
  required: ' (obligatorio)',
  cancel: 'Cancelar',
  notKnown: 'No consta',
  sex: { female: 'Mujer', male: 'Hombre', other: 'Otro' },
  age: (years) => `${years} ${plural(years, 'año', 'años')}`,
  summary: {
    ready: 'Al día',
    out_of_date: 'Desactualizado',
    generating: 'Redactando…',
    failed: 'Falló',
    none: 'Aún no',
  },
  work: esWork,

  patientList: {
    assigned: 'Pacientes asignados a usted.',
    assignedCount: (count) => `${plural(count, '1 paciente asignado', `${count} pacientes asignados`)} a usted`,
    search: 'Buscar por nombre o MRN',
    noWork: 'No hay trabajo pendiente en esta cola.',
    noMatch: 'Ningún paciente coincide.',
    nothingWaiting: 'Nada pendiente',
    need: {
      facts: (count) => `${count} ${plural(count, 'dato', 'datos')} por revisar`,
      conflicts: (count) => `${count} ${plural(count, 'posible conflicto', 'posibles conflictos')}`,
      failed: (count) => `${count} ${plural(count, 'documento fallido', 'documentos fallidos')}`,
      concerns: (count) => `${count} ${plural(count, 'inquietud abierta', 'inquietudes abiertas')} del paciente`,
    },
    caption: 'Pacientes asignados a usted',
    loading: 'Cargando pacientes',
    emptyTitle: 'Aún no hay pacientes',
    emptyText: 'Todavía no tiene pacientes asignados. Cree uno o pida acceso a un administrador.',
    create: 'Crear paciente',
    added: (name) => `Se añadió a ${name} y se le asignó a usted.`,
    failedFor: (count, name) =>
      `${count} ${plural(count, 'documento fallido', 'documentos fallidos')} de ${name}`,
    columns: {
      name: { label: 'Paciente' },
      needs: { label: 'Requiere atención' },
      summary: { label: 'Resumen' },
    },
    openWork: ({ facts, conflicts, failed, reading }) => {
      const parts: string[] = []
      if (facts > 0) parts.push(`${facts} ${plural(facts, 'dato', 'datos')} por revisar`)
      if (conflicts > 0) {
        parts.push(`${conflicts} ${plural(conflicts, 'posible conflicto abierto', 'posibles conflictos abiertos')}`)
      }
      const sentences: string[] = []
      if (parts.length > 0) sentences.push(`${facts + conflicts === 1 ? 'Queda' : 'Quedan'} ${parts.join(' y ')}.`)
      if (failed > 0) {
        sentences.push(plural(failed, '1 documento no se pudo leer.', `${failed} documentos no se pudieron leer.`))
      }
      if (reading > 0) {
        sentences.push(plural(reading, '1 documento se está leyendo todavía.', `${reading} documentos se están leyendo todavía.`))
      }
      return sentences.length > 0 ? sentences.join(' ') : 'No hay nada pendiente de revisión.'
    },
    lanes: { label: 'Mostrar pacientes' },
    form: {
      mrn: 'MRN',
      fullName: 'Nombre completo',
      dateOfBirth: 'Fecha de nacimiento',
      sex: 'Sexo',
      enterMrn: 'Escriba el MRN.',
      enterName: 'Escriba el nombre completo.',
    },
  },
}

/** The languages the picker offers, each named in its own language, so a reader finds
 * theirs whatever the screen is showing. The first is the default. */
export const LANGUAGES = [
  { id: 'en', name: 'English', messages: en },
  { id: 'es', name: 'Español', messages: es },
] as const

export type Language = (typeof LANGUAGES)[number]['id']

export function messagesFor(language: Language): Messages {
  return LANGUAGES.find((l) => l.id === language)!.messages
}
