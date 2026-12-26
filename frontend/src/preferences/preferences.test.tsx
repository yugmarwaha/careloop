import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePreferences } from './context'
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
