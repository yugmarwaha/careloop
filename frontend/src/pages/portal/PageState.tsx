import { messagesFor } from '../../preferences/messages'
import type { ReactNode } from 'react'
import { PageHeading, StateMessage } from '../../components'
import type { Loaded } from './useLoaded'

/** A portal page before its data is there: its heading, then loading or the error
 * with **Try again**. Once the data is there, `children` renders it. */
export function PageState<T>({ title, loaded, children, spanish = false, home = false }: {
  title: string
  spanish?: boolean
  home?: boolean
  loaded: Loaded<T>
  children: (data: T) => ReactNode
}) {
  if (loaded.data !== null) return <>{children(loaded.data)}</>
  return (
    <div className={home ? 'portal-page portal-home' : 'portal-page'}>
      <PageHeading title={title} />
      {loaded.error ? (
        <StateMessage variant="error" onRetry={loaded.retry}>
          {loaded.error}
        </StateMessage>
      ) : (
        <StateMessage variant="loading" label={messagesFor(spanish ? 'es' : 'en').portalRecord.loading} />
      )}
    </div>
  )
}
