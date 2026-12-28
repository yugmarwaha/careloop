import { useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { clampRailWidth, PreferencesContext, RAIL_WIDTH, type Preferences, type Rail, type Theme } from './context'
import { LANGUAGES, messagesFor, type Language } from './messages'

const THEME_KEY = 'careloop.theme'
const LANGUAGE_KEY = 'careloop.language'
const RAIL_KEY = 'careloop.rail'
const RAIL_WIDTH_KEY = 'careloop.railWidth'

/** A stored choice, if it is one of `allowed`. Storage that throws (some private
 * windows) or holds something else counts as no choice. */
function stored<T extends string>(key: string, allowed: readonly T[]): T | null {
  try {
    const value = window.localStorage.getItem(key)
    return allowed.includes(value as T) ? (value as T) : null
  } catch {
    return null
  }
}

function remember(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Kept for this visit only.
  }
}

/** With no stored choice: the system's colour scheme, and Spanish when the browser
 * asks for it first. jsdom has no matchMedia, so tests start light and in English. */
function firstTheme(): Theme {
  return stored(THEME_KEY, ['light', 'dark']) ??
    (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
}

function firstLanguage(): Language {
  const ids = LANGUAGES.map((l) => l.id)
  return stored(LANGUAGE_KEY, ids) ?? (navigator.language?.toLowerCase().startsWith('es') ? 'es' : 'en')
}

/** With no stored choice the rail starts as icons: the page gets the width, and one
 * click on the rail's toggle shows the words. */
function firstRail(): Rail {
  return stored(RAIL_KEY, ['collapsed', 'expanded']) ?? 'collapsed'
}

/** The width last dragged to, or 220 px; a stored value that is not a number counts as
 * none, and one out of bounds is clamped. */
function firstRailWidth(): number {
  try {
    const value = Number(window.localStorage.getItem(RAIL_WIDTH_KEY) ?? NaN)
    return Number.isFinite(value) ? clampRailWidth(value) : RAIL_WIDTH.initial
  } catch {
    return RAIL_WIDTH.initial
  }
}

/** Holds the theme, language, rail and its width for every screen and remembers them in
 * this browser. The first two it also sets on <html>: `data-theme`, which switches the
 * colour tokens (styles/tokens.css), and `lang`, which tells screen readers which voice
 * to use. Applied before paint, so a dark choice never flashes light. The rail is read by the shell (Layout.tsx) alone. */
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(firstTheme)
  const [language, setLanguageState] = useState<Language>(firstLanguage)
  const [rail, setRailState] = useState<Rail>(firstRail)
  const [railWidth, setRailWidthState] = useState<number>(firstRailWidth)

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useLayoutEffect(() => {
    document.documentElement.lang = language
  }, [language])

  const value = useMemo<Preferences>(
    () => ({
      theme,
      setTheme: (next) => {
        setThemeState(next)
        remember(THEME_KEY, next)
      },
      language,
      setLanguage: (next) => {
        setLanguageState(next)
        remember(LANGUAGE_KEY, next)
      },
      rail,
      setRail: (next) => {
        setRailState(next)
        remember(RAIL_KEY, next)
      },
      railWidth,
      setRailWidth: (next) => {
        const width = clampRailWidth(next)
        setRailWidthState(width)
        remember(RAIL_WIDTH_KEY, String(width))
      },
      text: messagesFor(language),
    }),
    [theme, language, rail, railWidth],
  )

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
}
