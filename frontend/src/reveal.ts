/** Scrolls `opened` to the top when it is stacked under `list`, where the user would not
 * see what they opened. Beside the list it is already in view, so nothing moves. Its
 * `scroll-margin-top` keeps it clear of the sticky banner. */
export function revealBelow(opened: Element | null, list: Element | null) {
  if (!opened || !list) return
  if (opened.getBoundingClientRect().top < list.getBoundingClientRect().bottom) return
  opened.scrollIntoView?.({ block: 'start' })
}
