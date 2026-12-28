import { createContext, useContext } from 'react'
import type { Role, User } from '../api/client'

/** Where the browser's session stands. `checking` lasts until `/auth/me` answers on
 * load; `unreachable` means the server could not be asked at all. */
export type Session =
  | { status: 'checking' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; user: User; justSignedIn?: boolean }
  | { status: 'unreachable'; message: string }

export interface Auth {
  session: Session
  /** Signs in, or throws `ApiError` with a message safe to show. */
  logIn: (email: string, password: string) => Promise<void>
  /** Ends the session on the server; the app is signed out even if that call fails. */
  logOut: () => Promise<void>
  dismissSignIn: () => void
}

export const AuthContext = createContext<Auth | null>(null)

/** The session and the sign-in actions. Only screens under `<AuthProvider>` use it,
 * which is every screen in `routes.tsx`. */
export function useAuth(): Auth {
  const auth = useContext(AuthContext)
  if (auth === null) throw new Error('useAuth() needs an <AuthProvider> above it.')
  return auth
}

const HOME: Record<Role, string> = {
  nurse: '/patients',
  clinician: '/patients',
  admin: '/admin',
  patient: '/portal',
}

/** The first screen for each role, where sign-in lands. */
export function homeFor(role: Role): string {
  return HOME[role]
}
