// The Facts tab's single-key shortcuts and the switch that turns them off, apart from
// ReviewActionBar so the screen that owns the key handler can use them too.
import { useState, type KeyboardEvent } from 'react'

export type ReviewAction = 'approve' | 'correct' | 'reject' | 'next' | 'previous'

/** The single-key shortcuts, in the order the list shows them. */
export const REVIEW_SHORTCUTS: { key: string; action: ReviewAction; words: string }[] = [
  { key: 'A', action: 'approve', words: 'Approve (an Unverified fact opens its confirmation)' },
  { key: 'C', action: 'correct', words: 'Correct' },
  { key: 'R', action: 'reject', words: 'Reject' },
  { key: 'J', action: 'next', words: 'Next fact' },
  { key: 'K', action: 'previous', words: 'Previous fact' },
]

export const KEY_OF = Object.fromEntries(REVIEW_SHORTCUTS.map((s) => [s.action, s.key])) as Record<ReviewAction, string>

/** The action a key press asks for, or null. A screen calls it from `onKeyDown` on the
 * element around the fact list and this bar, so the keys work only while focus is
 * there (WCAG 2.1.4). Keys typed into a field or a form, held down, or pressed with a
 * modifier are never shortcuts, so a note can say "A" and no form is ever submitted by
 * one: the Unverified confirmation's **Approve anyway** has no key. */
export function reviewShortcut(event: KeyboardEvent<HTMLElement>): ReviewAction | null {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return null
  const target = event.target as HTMLElement
  if (target.closest('input, textarea, select, form, [contenteditable="true"]')) return null
  const found = REVIEW_SHORTCUTS.find((s) => s.key.toLowerCase() === event.key.toLowerCase())
  return found?.action ?? null
}

const SETTING = 'careloop.reviewShortcuts'

/** Whether the shortcuts are on, remembered in this browser. On by default; storage
 * that throws or is empty (a private window) leaves them on for this visit. */
export function useShortcutSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return window.localStorage.getItem(SETTING) !== 'off'
    } catch {
      return true
    }
  })
  function change(next: boolean) {
    setOn(next)
    try {
      window.localStorage.setItem(SETTING, next ? 'on' : 'off')
    } catch {
      // Kept for this visit only.
    }
  }
  return [on, change]
}
