import { createContext, useContext } from 'react'
import { messagesFor, type Language, type Messages } from './messages'

export type Theme = 'light' | 'dark'
/** The rail down the left: icons only, or wide with each link's words (decision ymarwaha/032). */
export type Rail = 'collapsed' | 'expanded'
/** The assigned patients listed under Patients in the wide rail: shown or folded away
 * (decision ymarwaha/033). */
export type RailPatients = 'open' | 'closed'
/** The wide rail's width in px, which the user sets by dragging its edge (decision
 * ymarwaha/035). Below `snap` a drag collapses the rail to icons instead. */
export const RAIL_WIDTH = { min: 180, max: 360, initial: 220, snap: 140 } as const

/** `width` held inside the wide rail's bounds, in whole px. */
export function clampRailWidth(width: number): number {
  return Math.round(Math.min(RAIL_WIDTH.max, Math.max(RAIL_WIDTH.min, width)))
}
export type { Language, Messages }

export interface Preferences {
  theme: Theme
  setTheme: (theme: Theme) => void
  language: Language
  setLanguage: (language: Language) => void
  rail: Rail
  setRail: (rail: Rail) => void
  /** The wide rail's width in px, always within `RAIL_WIDTH`. */
  railWidth: number
  setRailWidth: (width: number) => void
  railPatients: RailPatients
  setRailPatients: (railPatients: RailPatients) => void
  /** Every word the interface says, in `language`. */
  text: Messages
}

export const PreferencesContext = createContext<Preferences | null>(null)

/** The theme, language, rail, its width and its patient list with their setters, for the controls that change them. Only
 * screens under `<PreferencesProvider>` use it, which is every screen in `routes.tsx`. */
export function usePreferences(): Preferences {
  const preferences = useContext(PreferencesContext)
  if (preferences === null) throw new Error('usePreferences() needs a <PreferencesProvider> above it.')
  return preferences
}

/** The interface's words in the chosen language. Reading words needs no provider: a
 * component rendered on its own, as in its tests, gets English. */
export function useText(): Messages {
  return useContext(PreferencesContext)?.text ?? messagesFor('en')
}
