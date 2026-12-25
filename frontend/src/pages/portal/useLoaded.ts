import { useEffect, useState } from 'react'
import { errorMessage } from '../../api/client'

export interface Loaded<T> {
  /** Null until the first load answers. */
  data: T | null
  /** A failed load's message, safe to show. */
  error: string | null
  /** Loads again, for **Try again**. */
  retry: () => void
}

/** What every portal page does first: call `load` once, keep its answer or its error,
 * and load again on **Try again**. An answer that comes after the page is gone is
 * dropped. `load` must not change between renders: pass a function defined outside
 * the component. */
export function useLoaded<T>(load: () => Promise<T>): Loaded<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    load().then(
      (loaded) => live && setData(loaded),
      (caught: unknown) => live && setError(errorMessage(caught)),
    )
    return () => {
      live = false
    }
  }, [load, attempt])

  return {
    data,
    error,
    retry: () => {
      setError(null)
      setAttempt((n) => n + 1)
    },
  }
}
