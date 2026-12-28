import { createContext } from 'react'

export type ListOrigin = 'all' | 'saved' | ''

export const SavedContext = createContext<{ origin: ListOrigin; ids: number[]; toggle: (id: number) => void }>({
  origin: '', ids: [], toggle: () => {},
})
