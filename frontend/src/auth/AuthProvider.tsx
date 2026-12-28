import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, ApiError, setUnauthorizedHandler } from '../api/client'
import { AuthContext, type Auth, type Session } from './context'

/** Holds who is signed in for every screen below it. On load it asks `/auth/me`, so a
 * reload keeps the session the cookie still carries. Any 401 from any call, such as
 * after an admin deactivates the user, signs the app out, and the route guards then
 * return to sign-in. The cookie itself is HttpOnly: this code never sees the token. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: 'checking' })

  useEffect(() => {
    let live = true
    const removeHandler = setUnauthorizedHandler(() => setSession({ status: 'signed-out' }))
    api
      .me()
      .then((user) => live && setSession({ status: 'signed-in', user }))
      .catch((error: unknown) => {
        if (!live || (error instanceof ApiError && error.status === 401)) return
        const message = error instanceof ApiError ? error.message : 'Something went wrong.'
        setSession({ status: 'unreachable', message })
      })
    return () => {
      live = false
      removeHandler()
    }
  }, [])

  const logIn = useCallback(async (email: string, password: string) => {
    const user = await api.logIn(email, password)
    setSession({ status: 'signed-in', user, justSignedIn: true })
  }, [])

  const dismissSignIn = useCallback(() => {
    setSession(current => current.status === 'signed-in' && current.justSignedIn
      ? { status: 'signed-in', user: current.user }
      : current)
  }, [])

  const logOut = useCallback(async () => {
    try {
      await api.logOut()
    } finally {
      setSession({ status: 'signed-out' })
    }
  }, [])

  const auth = useMemo<Auth>(() => ({ session, logIn, logOut, dismissSignIn }), [session, logIn, logOut, dismissSignIn])
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>
}
