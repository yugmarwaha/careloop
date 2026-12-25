import { act, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePreferences, useText } from './context'
import { LANGUAGES } from './messages'
import { PreferencesProvider } from './PreferencesProvider'

function reset() {
  window.localStorage.clear()
  delete document.documentElement.dataset.theme
  document.documentElement.lang = 'en'
}

beforeEach(reset)
afterEach(reset)

const wrapper = PreferencesProvider

describe('PreferencesProvider', () => {
  it('starts light and in English, and says so on <html>', () => {
    const { result } = renderHook(usePreferences, { wrapper })

    expect(result.current.theme).toBe('light')
    expect(result.current.language).toBe('en')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.lang).toBe('en')
  })

  it('switches the theme and language, sets them on <html> and remembers them', () => {
    const { result } = renderHook(usePreferences, { wrapper })

    act(() => result.current.setTheme('dark'))
    act(() => result.current.setLanguage('es'))

    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.lang).toBe('es')
    expect(result.current.text.logOut).toBe('Cerrar sesión')
    expect(window.localStorage.getItem('careloop.theme')).toBe('dark')
    expect(window.localStorage.getItem('careloop.language')).toBe('es')
  })

  it('starts from the remembered choices', () => {
    window.localStorage.setItem('careloop.theme', 'dark')
    window.localStorage.setItem('careloop.language', 'es')

    const { result } = renderHook(usePreferences, { wrapper })

    expect(result.current.theme).toBe('dark')
    expect(result.current.language).toBe('es')
  })

  it('starts with the rail collapsed, and remembers it widened', () => {
    const { result } = renderHook(usePreferences, { wrapper })
    expect(result.current.rail).toBe('collapsed')

    act(() => result.current.setRail('expanded'))

    expect(result.current.rail).toBe('expanded')
    expect(window.localStorage.getItem('careloop.rail')).toBe('expanded')
  })

  it('starts the wide rail at 220 px, keeps a set width within bounds, and remembers it', () => {
    window.localStorage.setItem('careloop.railWidth', 'wide')
    const { result } = renderHook(usePreferences, { wrapper })
    expect(result.current.railWidth).toBe(220)

    act(() => result.current.setRailWidth(500))
    expect(result.current.railWidth).toBe(360)
    act(() => result.current.setRailWidth(260.4))
    expect(result.current.railWidth).toBe(260)
    expect(window.localStorage.getItem('careloop.railWidth')).toBe('260')
  })

  it('starts with the rail\'s patient list open, and remembers it folded', () => {
    const { result } = renderHook(usePreferences, { wrapper })
    expect(result.current.railPatients).toBe('open')

    act(() => result.current.setRailPatients('closed'))

    expect(result.current.railPatients).toBe('closed')
    expect(window.localStorage.getItem('careloop.railPatients')).toBe('closed')
  })

  it('ignores a stored value it does not offer', () => {
    window.localStorage.setItem('careloop.theme', 'sepia')
    window.localStorage.setItem('careloop.language', 'hi')
    window.localStorage.setItem('careloop.rail', 'huge')
    window.localStorage.setItem('careloop.railPatients', 'maybe')

    const { result } = renderHook(usePreferences, { wrapper })

    expect(result.current.theme).toBe('light')
    expect(result.current.language).toBe('en')
    expect(result.current.rail).toBe('collapsed')
    expect(result.current.railPatients).toBe('open')
  })

  it('follows the system colour scheme when nothing is stored', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-color-scheme: dark)' }))

    const { result } = renderHook(usePreferences, { wrapper })

    expect(result.current.theme).toBe('dark')
  })

  it('still works when storage refuses, for this visit only', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    const { result } = renderHook(usePreferences, { wrapper })

    act(() => result.current.setTheme('dark'))

    expect(result.current.theme).toBe('dark')
    vi.restoreAllMocks()
  })
})

describe('the messages', () => {
  it('give every language every word English has', () => {
    const english = LANGUAGES[0].messages
    for (const { messages } of LANGUAGES) {
      expect(Object.keys(messages).sort()).toEqual(Object.keys(english).sort())
      expect(Object.keys(messages.roles).sort()).toEqual(Object.keys(english.roles).sort())
    }
  })

  it('are English for a component rendered without the provider', () => {
    function Words() {
      return <p>{useText().logOut}</p>
    }
    render(<Words />)

    expect(screen.getByText('Log out')).toBeInTheDocument()
  })

  it('refuse the setters without the provider, so a missing one fails loudly', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => renderHook(usePreferences)).toThrow(/PreferencesProvider/)
    vi.restoreAllMocks()
  })
})
