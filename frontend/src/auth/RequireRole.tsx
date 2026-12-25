import { Navigate, Outlet, useLocation } from 'react-router'
import type { Role } from '../api/client'
import { Notice } from '../components'
import { homeFor, useAuth } from './context'

/** A route guard: the child routes render only for a signed-in user whose role is in
 * `roles`. Signed out, it goes to sign-in and remembers where the user was going.
 * A user whose role cannot use the screen goes to their own first screen. It only
 * hides screens: the backend checks every request again (docs/spec.md, Roles and
 * access control). */
export function RequireRole({ roles }: { roles: readonly Role[] }) {
  const { session } = useAuth()
  const location = useLocation()

  switch (session.status) {
    case 'checking':
      return <p role="status">Checking your session…</p>
    case 'unreachable':
      return <Notice tone="error">{session.message}</Notice>
    case 'signed-out':
      return <Navigate to="/sign-in" replace state={{ from: location.pathname + location.search }} />
    case 'signed-in':
      return roles.includes(session.user.role) ? (
        <Outlet />
      ) : (
        <Navigate to={homeFor(session.user.role)} replace />
      )
  }
}

/** The start page: sends a signed-in user to their role's first screen. Put it
 * under a `RequireRole` that allows every role. */
export function HomeRedirect() {
  const { session } = useAuth()
  if (session.status !== 'signed-in') return null
  return <Navigate to={homeFor(session.user.role)} replace />
}
