import { useMatch, useSearchParams } from 'react-router'
import { Bookmark } from 'lucide-react'
import { useContext, useState, type ReactNode } from 'react'
import { useText } from './preferences/context'
import { SavedContext, type ListOrigin } from './savedContext'

// Only identifiers are kept, in memory for the signed-in session.
export function SavedPatients({ children, owner }: { children: ReactNode; owner?: number }) {
  const [ids, setIds] = useState<number[]>([])
  // Remember the last list during chart navigation. Only known destinations
  // can be restored, and a direct chart visit defaults to Worklist.
  const onList = useMatch('/patients')
  const [params] = useSearchParams()
  const view = params.get('view')
  const [origin, setOrigin] = useState<ListOrigin>('')
  const current = view === 'all' || view === 'saved' ? view : ''
  const [previousOwner, setOwner] = useState(owner)
  if (previousOwner !== owner) {
    setOwner(owner)
    setIds([])
    setOrigin(onList ? current : '')
  } else if (onList && current !== origin) {
    setOrigin(current)
  }
  function toggle(id: number) {
    setIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id])
  }
  return <SavedContext.Provider value={{ ids, toggle, origin }}>{children}</SavedContext.Provider>
}

export function SavePatient({ id, name }: { id: number; name: string }) {
  const { ids, toggle } = useContext(SavedContext)
  const saved = ids.includes(id)
  const text = useText()
  return (
    <button type="button" className="save-patient" aria-pressed={saved}
      aria-label={text.rounds.save + ' ' + name} onClick={() => toggle(id)}>
      <Bookmark size={18} aria-hidden="true" fill={saved ? 'currentColor' : 'none'} />
    </button>
  )
}
