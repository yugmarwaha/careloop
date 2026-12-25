import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { RAIL_WIDTH, usePreferences } from './preferences/context'

const STEP = 16 // px per arrow key press

/** The handle on the rail's right edge that sets the wide rail's width (decision
 * ymarwaha/035). Dragging sets it live within `RAIL_WIDTH`. Dragging below `snap`
 * collapses the rail to icons, and dragging out from the icons widens it again.
 * Double-click puts back 220 px. It is a focusable separator: Left and Right move the
 * edge 16 px (Left past the minimum collapses, Right from icons widens), Home and End
 * go to the bounds. The width and the rail are the `railWidth` and `rail` preferences,
 * so the choice lasts. `onDragging` tells the shell to stop easing the column and to
 * stop text selection while the pointer is down. index.css hides it under 768 px, where
 * the rail is a row. */
export function RailResizer({ onDragging }: { onDragging: (dragging: boolean) => void }) {
  const { rail, setRail, railWidth, setRailWidth, text } = usePreferences()
  // The rail's left edge, read once per drag: the width is the pointer's distance from it.
  const left = useRef<number | null>(null)
  const expanded = rail === 'expanded'

  function widthAt(x: number) {
    if (x < RAIL_WIDTH.snap) {
      if (expanded) setRail('collapsed')
      return
    }
    setRailWidth(x)
    if (!expanded) setRail('expanded')
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault() // no text selection, and keeps the focus where it was
    event.currentTarget.setPointerCapture(event.pointerId)
    left.current = event.currentTarget.parentElement?.getBoundingClientRect().left ?? 0
    onDragging(true)
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (left.current === null) return
    widthAt(event.clientX - left.current)
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    if (left.current === null) return
    left.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    onDragging(false)
  }

  function reset() {
    setRailWidth(RAIL_WIDTH.initial)
    setRail('expanded')
  }

  function key(event: KeyboardEvent<HTMLDivElement>) {
    const from = expanded ? railWidth : RAIL_WIDTH.snap - 1
    const to = {
      ArrowLeft: expanded && railWidth - STEP < RAIL_WIDTH.min ? 0 : from - STEP,
      ArrowRight: expanded ? from + STEP : RAIL_WIDTH.min,
      Home: RAIL_WIDTH.min,
      End: RAIL_WIDTH.max,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    widthAt(to)
  }

  return (
    // A focusable separator is interactive (WAI-ARIA window splitter), so it takes the
    // keys and a tab stop.
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={text.railResize}
      aria-valuemin={RAIL_WIDTH.min}
      aria-valuemax={RAIL_WIDTH.max}
      aria-valuenow={expanded ? railWidth : RAIL_WIDTH.min}
      aria-valuetext={expanded ? `${railWidth} px` : text.railResizeCollapsed}
      tabIndex={0}
      className="app-rail__resizer"
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={reset}
      onKeyDown={key}
    />
  )
}
