import { Navigate, type RouteObject } from 'react-router'
import type { Role } from './api/client'
import { AuthProvider } from './auth/AuthProvider'
import { HomeRedirect, RequireRole } from './auth/RequireRole'
import Layout from './Layout'
import AccountPage from './pages/AccountPage'
import AdminAccess from './pages/AdminAccess'
import AdminAudit from './pages/AdminAudit'
import AdminPage from './pages/AdminPage'
import ConflictsPage from './pages/ConflictsPage'
import DocumentsPage from './pages/DocumentsPage'
import FactReviewPage from './pages/FactReviewPage'
import NotFoundPage from './pages/NotFoundPage'
import PatientListPage from './pages/PatientListPage'
import PatientOverviewPage from './pages/PatientOverviewPage'
import PatientWorkspace from './pages/PatientWorkspace'
import MyHealthPage from './pages/portal/MyHealthPage'
import PortalDocumentsPage from './pages/portal/PortalDocumentsPage'
import PortalHistoryPage from './pages/portal/PortalHistoryPage'
import PortalHomePage from './pages/portal/PortalHomePage'
import PortalMessagesPage from './pages/portal/PortalMessagesPage'
import SummaryPage from './pages/SummaryPage'
import TimelinePage from './pages/TimelinePage'
import SignInPage from './pages/SignInPage'
import { PreferencesProvider } from './preferences/PreferencesProvider'

const EVERY_ROLE: readonly Role[] = ['nurse', 'clinician', 'admin', 'patient']
const STAFF: readonly Role[] = ['nurse', 'clinician']

// Each screen adds its route here, under the guard for the roles that may use it.
export const routes: RouteObject[] = [
  {
    path: '/',
    element: (
      <PreferencesProvider>
        <AuthProvider>
          <Layout />
        </AuthProvider>
      </PreferencesProvider>
    ),
    children: [
      { path: 'sign-in', element: <SignInPage /> },
      {
        element: <RequireRole roles={EVERY_ROLE} />,
        children: [
          { index: true, element: <HomeRedirect /> },
          { path: 'account', element: <AccountPage /> },
        ],
      },
      {
        element: <RequireRole roles={STAFF} />,
        children: [
          { path: 'patients', element: <PatientListPage /> },
          {
            // The patient workspace: one child route per tab (see PatientWorkspace).
            path: 'patients/:patientId',
            element: <PatientWorkspace />,
            children: [
              { index: true, element: <Navigate to="documents" replace /> },
              { path: 'documents', element: <DocumentsPage /> },
              { path: 'facts', element: <FactReviewPage /> },
              { path: 'conflicts', element: <ConflictsPage /> },
              { path: 'timeline', element: <TimelinePage /> },
              { path: 'summary', element: <SummaryPage /> },
              { path: 'patient-overview', element: <PatientOverviewPage /> },
            ],
          },
        ],
      },
      {
        element: <RequireRole roles={['admin']} />,
        children: [
          { path: 'admin', element: <AdminPage /> },
          { path: 'admin/access', element: <AdminAccess /> },
          { path: 'admin/audit', element: <AdminAudit /> },
        ],
      },
      {
        // The patient's own portal (decision raggarwal24/015): one page per rail link.
        element: <RequireRole roles={['patient']} />,
        children: [
          { path: 'portal', element: <PortalHomePage /> },
          { path: 'portal/health', element: <MyHealthPage /> },
          { path: 'portal/documents', element: <PortalDocumentsPage /> },
          { path: 'portal/history', element: <PortalHistoryPage /> },
          { path: 'portal/messages', element: <PortalMessagesPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
