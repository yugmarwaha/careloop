import { expect, it, vi } from 'vitest'
import { revealBelow } from './reveal'

function box(top: number, bottom: number) {
  const element = document.createElement('div')
  element.getBoundingClientRect = () => ({ top, bottom }) as DOMRect
  element.scrollIntoView = vi.fn()
  return element
}

it('scrolls to what opened under the list, and leaves the page still when it opened beside it', () => {
  const list = box(100, 500)
  const under = box(520, 900)
  const beside = box(100, 900)
  revealBelow(under, list)
  revealBelow(beside, list)
  expect(under.scrollIntoView).toHaveBeenCalledWith({ block: 'start' })
  expect(beside.scrollIntoView).not.toHaveBeenCalled()
})
