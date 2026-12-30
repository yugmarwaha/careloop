import type { Role, Sex, SummaryState } from '../api/client'
import { formatDate } from '../format'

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
  staffReplies: {
    title: 'Patient concerns',
    open: (n: number) => `${n.toLocaleString('en-US')} open`,
    loading: 'Loading patient concerns',
    failed: 'The patient’s concerns could not be loaded.',
    empty: (name = 'the patient') => `No open concerns from ${name}.`,
    fact: (name: string | null) => `See ${name || 'the fact'} on the Facts tab`,
    subject: (name: string) => `Concern about ${name}`,
    label: (subject: string) => `Reply about ${subject}`,
    placeholder: (name = 'the patient') => `Reply to ${name}…`,
    required: (max: number) => `Enter a reply of 1 to ${max.toLocaleString('en-US')} characters.`,
    send: 'Send reply', sending: 'Sending…',
    saved: 'Reply saved.',
    hidden: 'Reply saved. It will appear in Messages when the document is visible.',
    sent: (name = 'the patient') => `Reply sent to ${name} in Messages.`,
  },
  skipLink: 'Skip to main content',
  mainNav: 'Main',
  navPatients: 'Patients',
  accessMatrix: {
    description: 'Manage which clinicians and nurses can open each patient’s record.',
    empty: 'Patients will appear here when added by clinical staff.',
    noStaff: 'No clinical staff yet.',
    grid: 'Staff assignments',
    inactive: 'Deactivated',
    staff: 'Staff',
    assigned: 'Assigned',
    loading: 'Loading assignments…',
    saving: 'Saving…',
    grant: 'Grant access',
    remove: 'Remove access',
    confirm: 'Remove access?',
    question: (staff: string, patient: string) => `Remove the assignment for ${staff} to ${patient}?`,
    granted: (staff: string, patient: string) => `${staff} can now open ${patient}’s record.`,
    removed: (staff: string, patient: string) => `Removed ${staff}’s assignment to ${patient}.`,
  },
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
    synthetic: 'Use synthetic data only',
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
  adminUsers: {
    administrator: 'Administrator',
    clinician: 'Clinician',
    created: (name: string) => `User created · ${name}`,
    signedOut: (name: string) => `Deactivated and signed out · ${name}`,
    linkedTo: (name: string) => `Linked to ${name}`,
    deactivateUser: (name: string) => `Deactivate ${name}`,
    question: (name: string) => `Deactivate ${name}?`,
    add: 'Add user',
    loading: 'Loading users',
    search: 'Search users',
    placeholder: 'Search name, email or role',
    noMatches: 'No matching users',
    empty: 'No users yet',
    clear: 'Clear search',
    details: 'Account details',
    select: 'Select a user to see account details.',
    role: 'Role',
    status: 'Status',
    active: 'Active',
    inactive: 'Deactivated',
    ownAccount: 'Your account',
    deactivating: 'Deactivating…',
    deactivate: 'Deactivate',
    consequence: 'This signs them out immediately and prevents them from signing in again.',
    patient: 'Patient',
    patientHint: 'This account can only view the selected patient’s record.',
    loadingPatients: 'Loading patients…',
    choosePatient: 'Choose a patient',
    noPatients: 'No patients yet',
    born: 'born ',
    missingName: 'Enter a full name.',
    invalidEmail: 'Enter a valid email address.',
    missingPatient: 'Choose a patient.',
    shortPassword: 'Enter at least 12 characters.',
    close: 'Close',
    fullName: 'Full name',
    email: 'Email',
    password: 'Initial password',
    passwordHint: 'At least 12 characters.',
    creating: 'Creating…',
    create: 'Create user',
  },
  navAccess: 'Patient access',
  navAudit: 'Audit log',
  adminAudit: {
    count: (n: number) => n + ' ' + plural(n, 'event', 'events'),
    title: 'Audit log',
    subtitle: 'Recent activity, newest first. All times in UTC.',
    time: 'Time',
    actor: 'Actor',
    action: 'Action',
    affected: 'Affected user',
    patient: 'Patient',
    search: 'Search by name or action',
    filter: 'Filter by action',
    all: 'All actions',
    activity: 'Recent activity',
    empty: 'No activity yet',
    none: 'No matching events',
    loading: 'Loading events…',
    more: 'Load older events',
    scope: 'Filters apply to loaded events.',
    actions: {
      'user.assigned': 'Access granted',
      'user.unassigned': 'Access removed',
      'user.created': 'User created',
      'user.deactivated': 'User deactivated',
      'patient.created': 'Patient created',
      'fact.approved': 'Fact approved',
      'fact.corrected': 'Fact corrected',
      'fact.rejected': 'Fact rejected',
      'fact.reopened': 'Fact reopened',
      'conflict.resolved': 'Conflict resolved',
      'conflict.dismissed': 'Conflict dismissed',
      'conflict.reopened': 'Conflict reopened',
      'summary.generated': 'Summary generated',
      'patient_overview.generated': 'Patient overview generated',
      'patient_overview.approved': 'Patient overview approved',
      'document.hidden_from_portal': 'Document hidden from portal',
      'document.shown_in_portal': 'Document shown in portal',
      'concern.raised': 'Concern raised',
      'concern.answered': 'Concern answered',
    },
  },
  patientPortal: 'Patient portal',
  clinicalWorkspace: 'Clinical workspace',
  administration: 'Administration',
  accountMenu: 'Account menu',
  // The button that widens the rail to show each link's words, or narrows it to icons.
  collapseSidebar: 'Collapse sidebar',
  expandSidebar: 'Expand sidebar',
  // The handle on the rail's right edge that sets its width (decision ymarwaha/035), and
  // the value it announces while the rail is icons only.
  railResize: 'Resize sidebar',
  railResizeCollapsed: 'Collapsed to icons',
  clearSearch: 'Clear search',
  // `weekStart` is the first column of the week: 0 is Sunday, 1 is Monday.
  calendar: {
    locale: 'en-US', weekStart: 0, open: 'Choose a date', month: 'Month', year: 'Year',
    previous: 'Previous month', next: 'Next month', clear: 'Clear', today: 'Today',
  },
  evidenceSearch: {
    title: 'Search documents', close: 'Close search', submit: 'Search',
    description: 'Finds passages in this patient’s documents. It decides nothing.',
    noIdentity: 'Patient name and MRN unavailable.',
    field: "Search this patient's documents", placeholder: 'Try metformin',
    prompt: 'Enter a word or phrase.', empty: 'No documents to search.', busy: 'Searching…',
    list: 'Passages found', page: 'Page', date: formatDate,
    open: (file: string, page: number) => `Open ${file}, page ${page}`,
    results: (count: number, query: string) => count
      ? `${count} ${plural(count, 'passage', 'passages')} found for “${query}”.`
      : `No passages found for “${query}”.`,
  },
  // The patient portal's rail.
  navHome: 'Home',
  portalHealth: {
    categories: 'Categories',
    medicines: 'Medicines',
    stopped_medicines: 'Stopped medicines',
    allergies: 'Allergies',
    conditions: 'Health conditions',
    test_results: 'Test results',
    print: 'Print',
    show: 'Show',
    filters: { all: 'All', verified: 'Verified only', not_yet_verified: 'Not yet verified' },
    counts: (verified: number, pending: number) =>
      `${verified.toLocaleString('en-US')} verified · ${pending.toLocaleString('en-US')} not yet verified`,
    empty: (category: string) => `No ${category.toLowerCase()} are listed in the records your clinic has.`,
    filtered: (category: string) => `No ${category.toLowerCase()} here match the filter.`,
    birth: (day: string) => `, born ${day}`,
    printed: (day: string) => `Printed on ${day}`,
    approved: (name: string, day: string) => `Verified by clinician: approved by ${name} on ${day}`,
    result: (value: string, day: string) => `${value} on ${day}`,
    hidden: 'amount on the original', missing: 'no value',
  },
  portalRecord: {
    loading: 'Loading your record',
    about: 'About this page',
    disclaimer: 'This page shows what your records say. It is not medical advice. Do not change or stop a medicine without talking to your clinician. If something here looks wrong, tell your clinic with "Something looks wrong".',
    correction: 'Your clinician corrected what the computer read.',
    pending: 'Read from your document by computer. Your clinician has not checked it yet.',
    hidden: 'See the original document for the amount',
    conflict: 'Your records do not agree about this. Your clinic is checking it.',
    quote: 'Your document says:', source: 'From:', page: 'page',
  },
  navMyHealth: 'My health',
  navDocuments: 'Documents',
  portalHome: {
    greeting: (name: string) => `Hello, ${name}`,
    born: 'Born', mrn: 'MRN', sections: 'Home sections',
    health: 'Health', updates: 'Updates', team: 'Care team',
    overview: 'Your overview', verified: 'Verified by clinician',
    noOverview: 'Your clinician has not written an overview of your latest records yet.',
    counts: (verified: number, pending: number) => verified + pending === 0
      ? 'No items to review yet.'
      : `${verified.toLocaleString('en-US')} ${plural(verified, 'item', 'items')} verified by your clinician, ${pending.toLocaleString('en-US')} not yet verified.`,
    allergies: 'Allergies', noAllergies: 'No allergies are listed in the records your clinic has.',
    careTeam: 'Your care team', noTeam: 'No one at your clinic is assigned to your care yet.',
    news: "What's new", allDocuments: 'All documents', recent: 'New',
    replies: (answers: number, open: number) => answers
      ? `${answers.toLocaleString('en-US')} ${plural(answers, 'reply', 'replies')} from your clinic`
      : open ? `${open.toLocaleString('en-US')} ${plural(open, 'message', 'messages')} waiting for your clinic.` : 'No replies yet',
  },
  portalDocuments: {
    instruction: 'Open an original file by selecting its name.',
    empty: 'Your clinic has not added any documents yet.',
    states: { ready: 'Ready', being_read: 'Being read', checking: 'Your clinic is checking this file' },
    added: 'Added by', upload: 'Added on',
    verified: (verified: number, total: number) => total === 0
      ? 'No items were read from it.'
      : `${verified} of ${total} ${plural(total, 'item', 'items')} verified`,
    wrongFile: 'This is not my document.',
    report: (file: string) => `Something looks wrong with ${file}`,
  },
  portalConcern: {
    report: 'Something looks wrong', prompt: 'Message to your clinic',
    write: 'Write', review: 'Review', reviewTitle: 'Review your message',
    item: 'Health record item', document: 'Document',
    note: 'Your clinic will review your message. Sending it won’t change your record.',
    placeholder: 'What should your clinic check?',
    required: (max: number) => `Enter a message of 1 to ${max.toLocaleString('en-US')} characters.`,
    edit: 'Edit message', preview: 'Review message',
    length: (length: number, max: number) => `${length.toLocaleString('en-US')} of ${max.toLocaleString('en-US')} characters`,
    send: 'Send message', sending: 'Sending…', sent: 'Sent to your clinic.',
    told: (date: string | null) => date ? `You told the clinic about this on ${date}` : 'You told the clinic about this',
  },
  navHistory: 'History',
  navMessages: 'Messages',
  // Every role's own account page.
  navAccount: 'My account',
  portalVisibility: {
    visible: 'Visible to patient', hidden: 'Hidden from patient',
    hide: 'Hide from patient', show: 'Show to patient',
    hideTitle: 'Hide from patient?', showTitle: 'Show to patient?',
    staff: 'Staff only', reason: 'Reason · Staff only', private: 'Never shown to the patient.',
    invalid: 'Enter a reason using 1 to 1,000 characters.',
    hiding: 'The document, its facts and related messages will disappear from the patient’s portal immediately. Staff will still have access.',
    restoring: 'The document, its facts and related messages will return to the patient’s portal immediately.',
    audit: 'This change is logged and may require a new overview approval.',
    changed: 'Portal visibility changed. Close this dialog and check the document again.',
    saving: 'Saving…', removed: 'Hidden from the patient portal', restored: 'Restored to the patient portal',
  },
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
  staffReplies: {
    title: 'Consultas del paciente',
    open: (n: number) => `${n.toLocaleString('es-ES')} ${plural(n, 'abierta', 'abiertas')}`,
    loading: 'Cargando las consultas del paciente',
    failed: 'No se pudieron cargar las consultas del paciente.',
    empty: (name) => `No hay consultas abiertas ${name ? 'de ' + name : 'del paciente'}.`,
    fact: (name) => `Ver ${name || 'el dato'} en la pestaña Datos`,
    subject: (name) => `Consulta sobre ${name}`,
    label: (subject) => `Responder sobre ${subject}`,
    placeholder: (name) => `Responder ${name ? 'a ' + name : 'al paciente'}…`,
    required: (max) => `Escribe una respuesta de 1 a ${max.toLocaleString('es-ES')} caracteres.`,
    send: 'Enviar respuesta', sending: 'Enviando…',
    saved: 'Respuesta guardada.',
    hidden: 'Respuesta guardada. Aparecerá en Mensajes cuando el documento esté visible.',
    sent: (name) => `Respuesta enviada ${name ? 'a ' + name : 'al paciente'} en Mensajes.`,
  },
  skipLink: 'Saltar al contenido principal',
  mainNav: 'Principal',
  navPatients: 'Pacientes',
  accessMatrix: {
    description: 'Gestiona qué profesionales pueden abrir el expediente de cada paciente.',
    empty: 'Los pacientes aparecerán aquí cuando el equipo clínico los registre.',
    noStaff: 'Aún no hay personal clínico.',
    grid: 'Asignaciones del personal',
    inactive: 'Desactivado',
    staff: 'Personal',
    assigned: 'Asignado',
    loading: 'Cargando asignaciones…',
    saving: 'Guardando…',
    grant: 'Dar acceso',
    remove: 'Retirar acceso',
    confirm: '¿Retirar el acceso?',
    question: (staff: string, patient: string) => `¿Retirar la asignación de ${staff} a ${patient}?`,
    granted: (staff: string, patient: string) => `${staff} ya puede abrir el expediente de ${patient}.`,
    removed: (staff: string, patient: string) => `Se retiró la asignación de ${staff} a ${patient}.`,
  },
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
    synthetic: 'Usa solo datos sintéticos',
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
  adminUsers: {
    administrator: 'Administrador',
    clinician: 'Profesional clínico',
    created: (name) => `Usuario creado · ${name}`,
    signedOut: (name) => `Desactivado y desconectado · ${name}`,
    linkedTo: (name) => `Vinculado a ${name}`,
    deactivateUser: (name) => `Desactivar a ${name}`,
    question: (name) => `¿Desactivar a ${name}?`,
    add: 'Agregar usuario',
    loading: 'Cargando usuarios',
    search: 'Buscar usuarios',
    placeholder: 'Buscar por nombre, correo o rol',
    noMatches: 'Sin resultados',
    empty: 'Aún no hay usuarios',
    clear: 'Borrar búsqueda',
    details: 'Datos de la cuenta',
    select: 'Elige un usuario para ver sus datos.',
    role: 'Rol',
    status: 'Estado',
    active: 'Activo',
    inactive: 'Desactivado',
    ownAccount: 'Tu cuenta',
    deactivating: 'Desactivando…',
    deactivate: 'Desactivar',
    consequence: 'Su sesión se cerrará de inmediato y no podrá volver a iniciar sesión.',
    patient: 'Paciente',
    patientHint: 'Solo tendrá acceso al historial del paciente seleccionado.',
    loadingPatients: 'Cargando pacientes…',
    choosePatient: 'Selecciona un paciente',
    noPatients: 'Aún no hay pacientes',
    born: 'nacimiento ',
    missingName: 'Escribe el nombre completo.',
    invalidEmail: 'Escribe un correo válido.',
    missingPatient: 'Selecciona un paciente.',
    shortPassword: 'Escribe al menos 12 caracteres.',
    close: 'Cerrar',
    fullName: 'Nombre completo',
    email: 'Correo electrónico',
    password: 'Contraseña inicial',
    passwordHint: 'Al menos 12 caracteres.',
    creating: 'Creando…',
    create: 'Crear usuario',
  },
  navAccess: 'Acceso a pacientes',
  navAudit: 'Auditoría',
  adminAudit: {
    count: (n: number) => n + ' ' + plural(n, 'evento', 'eventos'),
    title: 'Registro de auditoría',
    subtitle: 'Actividad reciente en orden cronológico inverso. Horas en UTC.',
    time: 'Hora',
    actor: 'Responsable',
    action: 'Acción',
    affected: 'Usuario afectado',
    patient: 'Paciente',
    search: 'Buscar por nombre o acción',
    filter: 'Filtrar por acción',
    all: 'Todas las acciones',
    activity: 'Actividad reciente',
    empty: 'Todavía no hay actividad',
    none: 'No hay coincidencias',
    loading: 'Cargando eventos…',
    more: 'Cargar eventos anteriores',
    scope: 'Los filtros se aplican a los eventos cargados.',
    actions: {
      'user.assigned': 'Acceso concedido',
      'user.unassigned': 'Acceso retirado',
      'user.created': 'Usuario creado',
      'user.deactivated': 'Usuario desactivado',
      'patient.created': 'Paciente creado',
      'fact.approved': 'Dato aprobado',
      'fact.corrected': 'Dato corregido',
      'fact.rejected': 'Dato rechazado',
      'fact.reopened': 'Dato reabierto',
      'conflict.resolved': 'Conflicto resuelto',
      'conflict.dismissed': 'Conflicto descartado',
      'conflict.reopened': 'Conflicto reabierto',
      'summary.generated': 'Resumen generado',
      'patient_overview.generated': 'Descripción general del paciente generada',
      'patient_overview.approved': 'Descripción general del paciente aprobada',
      'document.hidden_from_portal': 'Documento ocultado del portal',
      'document.shown_in_portal': 'Documento mostrado en el portal',
      'concern.raised': 'Inquietud enviada',
      'concern.answered': 'Inquietud respondida',
    },
  },
  patientPortal: 'Portal del paciente',
  clinicalWorkspace: 'Área clínica',
  administration: 'Administración',
  accountMenu: 'Menú de cuenta',
  collapseSidebar: 'Contraer barra lateral',
  expandSidebar: 'Expandir barra lateral',
  railResize: 'Cambiar el ancho de la barra lateral',
  railResizeCollapsed: 'Reducida a iconos',
  clearSearch: 'Borrar búsqueda',
  calendar: {
    locale: 'es', weekStart: 1, open: 'Elegir una fecha', month: 'Mes', year: 'Año',
    previous: 'Mes anterior', next: 'Mes siguiente', clear: 'Borrar', today: 'Hoy',
  },
  evidenceSearch: {
    title: 'Buscar documentos', close: 'Cerrar búsqueda', submit: 'Buscar',
    description: 'Busca pasajes en los documentos de este paciente. No toma decisiones.',
    noIdentity: 'Nombre y número de historia clínica no disponibles.',
    field: 'Buscar en los documentos de este paciente', placeholder: 'Prueba metformin',
    prompt: 'Escribe una palabra o frase.', empty: 'No hay documentos para buscar.', busy: 'Buscando…',
    list: 'Pasajes encontrados', page: 'Página',
    date: (day) => new Date(day + 'T00:00:00').toLocaleDateString('es-ES', {
      day: 'numeric', month: 'short', year: 'numeric',
    }),
    open: (file, page) => `Abrir ${file}, página ${page}`,
    results: (count, query) => count
      ? `${count} ${plural(count, 'pasaje encontrado', 'pasajes encontrados')} para «${query}».`
      : `No se encontraron pasajes para «${query}».`,
  },
  navHome: 'Inicio',
  portalHealth: {
    categories: 'Categorías',
    medicines: 'Medicamentos',
    stopped_medicines: 'Medicamentos suspendidos',
    allergies: 'Alergias',
    conditions: 'Enfermedades',
    test_results: 'Análisis',
    print: 'Imprimir',
    show: 'Mostrar',
    filters: { all: 'Todos', verified: 'Verificados', not_yet_verified: 'Sin verificar' },
    counts: (verified, pending) =>
      `${verified.toLocaleString('es-ES')} ${plural(verified, 'verificado', 'verificados')} · ${pending.toLocaleString('es-ES')} sin verificar`,
    empty: (category) => `No hay ${category.toLowerCase()} en los registros de tu clínica.`,
    filtered: (category) => `No hay ${category.toLowerCase()} que coincidan con el filtro.`,
    birth: day => `, fecha de nacimiento: ${day}`,
    printed: day => `Impreso el ${day}`,
    approved: (name, day) => `Verificado por un profesional clínico: ${name} el ${day}`,
    result: (value, day) => `${value} el ${day}`,
    hidden: 'cantidad en el original', missing: 'sin valor',
  },
  portalRecord: {
    loading: 'Cargando tu expediente',
    about: 'Acerca de esta página',
    disclaimer: 'Esta página muestra lo que dicen tus registros. No es un consejo médico. No cambies ni suspendas un medicamento sin hablar con tu profesional clínico. Si algo parece incorrecto, avisa a tu clínica con "Hay un problema".',
    correction: 'Tu profesional clínico corrigió la lectura automática.',
    pending: 'Lectura automática del documento. Tu profesional clínico aún no la ha revisado.',
    hidden: 'Consulta el documento original para ver la cantidad',
    conflict: 'Tus documentos no coinciden. La clínica lo está revisando.',
    quote: 'Tu documento dice:', source: 'De:', page: 'pág.',
  },
  navMyHealth: 'Mi salud',
  navDocuments: 'Documentos',
  portalHome: {
    greeting: (name) => `Hola, ${name}`,
    born: 'Fecha de nacimiento', mrn: 'N.º de historia', sections: 'Secciones de inicio',
    health: 'Salud', updates: 'Novedades', team: 'Equipo',
    overview: 'Tu resumen', verified: 'Verificado por un profesional clínico',
    noOverview: 'Tu médico aún no ha escrito un resumen de tus últimos registros.',
    counts: (verified, pending) => verified + pending === 0
      ? 'Aún no hay datos para revisar.'
      : `${verified.toLocaleString('es')} ${plural(verified, 'dato verificado', 'datos verificados')} por tu médico y ${pending.toLocaleString('es')} sin verificar.`,
    allergies: 'Alergias', noAllergies: 'No figuran alergias en los registros de tu clínica.',
    careTeam: 'Tu equipo de atención', noTeam: 'Tu clínica aún no te ha asignado un equipo de atención.',
    news: 'Novedades', allDocuments: 'Todos los documentos', recent: 'Nuevo',
    replies: (answers, open) => answers
      ? `${answers.toLocaleString('es')} ${plural(answers, 'respuesta', 'respuestas')} de tu clínica`
      : open ? `${open.toLocaleString('es')} ${plural(open, 'mensaje pendiente', 'mensajes pendientes')} de respuesta.` : 'Aún no hay respuestas',
  },
  portalDocuments: {
    instruction: 'Selecciona el nombre de un archivo para abrir el original.',
    empty: 'Tu clínica aún no ha compartido documentos.',
    states: { ready: 'Listo', being_read: 'En lectura', checking: 'Tu clínica está revisando este archivo' },
    added: 'Agregado por', upload: 'Agregado el',
    verified: (verified, total) => total === 0
      ? 'No se leyeron datos de este archivo.'
      : `${verified} de ${total} ${plural(total, 'elemento verificado', 'elementos verificados')}`,
    wrongFile: 'Este no es mi documento.',
    report: (file) => `Hay un problema con ${file}`,
  },
  portalConcern: {
    report: 'Hay un problema', prompt: 'Mensaje para tu clínica',
    write: 'Escribir', review: 'Revisar', reviewTitle: 'Revisa tu mensaje',
    item: 'Dato de salud', document: 'Documento',
    note: 'Tu clínica revisará tu mensaje. Enviarlo no cambiará tu historial.',
    placeholder: '¿Qué debe revisar tu clínica?',
    required: (max) => `Escribe entre 1 y ${max.toLocaleString('es')} caracteres.`,
    edit: 'Editar mensaje', preview: 'Revisar mensaje',
    length: (length, max) => `${length.toLocaleString('es')} de ${max.toLocaleString('es')} caracteres`,
    send: 'Enviar mensaje', sending: 'Enviando…', sent: 'Enviado a tu clínica.',
    told: (date) => date ? `Avisaste a tu clínica el ${date}` : 'Ya avisaste a tu clínica',
  },
  navHistory: 'Historial',
  navMessages: 'Mensajes',
  navAccount: 'Mi cuenta',
  portalVisibility: {
    visible: 'Visible para el paciente', hidden: 'Oculto para el paciente',
    hide: 'Ocultar al paciente', show: 'Mostrar al paciente',
    hideTitle: '¿Ocultar al paciente?', showTitle: '¿Mostrar al paciente?',
    staff: 'Solo personal', reason: 'Motivo · Solo personal', private: 'Nunca se muestra al paciente.',
    invalid: 'Escribe un motivo de 1 a 1000 caracteres.',
    hiding: 'El documento, sus datos y los mensajes relacionados desaparecerán de inmediato del portal del paciente. El personal conservará el acceso.',
    restoring: 'El documento, sus datos y los mensajes relacionados volverán de inmediato al portal del paciente.',
    audit: 'El cambio queda registrado y puede requerir una nueva aprobación del resumen.',
    changed: 'La visibilidad cambió. Cierra este diálogo y revisa el documento de nuevo.',
    saving: 'Guardando…', removed: 'Oculto en el portal del paciente', restored: 'Restaurado en el portal del paciente',
  },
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
