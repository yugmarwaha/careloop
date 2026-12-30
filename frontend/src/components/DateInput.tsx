import { useId, useRef, useState, type KeyboardEvent, type ToggleEvent } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { useText } from '../preferences/context'
import { Select } from './Select'
import type { FieldControlProps } from './Field'
import './DateInput.css'

export interface DateInputProps extends Partial<FieldControlProps> {
  /** `YYYY-MM-DD`, or empty for no date. */
  value: string
  onChange: (value: string) => void
  /** The latest date allowed, `YYYY-MM-DD`. */
  max?: string
  disabled?: boolean
}

const FIRST_YEAR = 1900
const parse = (iso: string) => new Date(`${iso}T00:00:00Z`)
const format = (date: Date) => date.toISOString().slice(0, 10)
/** Today as `YYYY-MM-DD` in the user's time zone. */
const today = () => new Date().toLocaleDateString('en-CA')

function addDays(iso: string, days: number) {
  const date = parse(iso)
  date.setUTCDate(date.getUTCDate() + days)
  return format(date)
}

/** The same day in another month, or that month's last day when it is shorter. */
function addMonths(iso: string, months: number) {
  const date = parse(iso)
  const day = date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() + months)
  date.setUTCDate(Math.min(day, new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()))
  return format(date)
}

/** A date the user can type, or pick from a calendar with month and year lists. Use it
 * for every date: the browser's own calendar cannot follow the theme or language, and
 * reaches a birth year only month by month. ESLint rejects a bare date input elsewhere. */
export function DateInput({ value, onChange, max, disabled, ...control }: DateInputProps) {
  const text = useText().calendar
  const panelId = useId()
  const input = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  // The day the arrow keys are on; its month is the one shown.
  const [day, setDay] = useState(today)

  const name = (iso: string, options: Intl.DateTimeFormatOptions) =>
    parse(iso).toLocaleDateString(text.locale, { ...options, timeZone: 'UTC' })
  const latest = max ?? `${Number(today().slice(0, 4)) + 10}-12-31`
  const clamp = (iso: string) => (iso > latest ? latest : iso < `${FIRST_YEAR}-01-01` ? `${FIRST_YEAR}-01-01` : iso)
  const move = (iso: string) => setDay(clamp(iso))
  const focusDay = () => panel.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()

  const year = Number(day.slice(0, 4))
  const month = Number(day.slice(5, 7)) - 1
  const first = `${day.slice(0, 8)}01`
  const start = addDays(first, -((parse(first).getUTCDay() - text.weekStart + 7) % 7))
  // Always six weeks, so the calendar keeps its height from month to month.
  const weeks = Array.from({ length: 6 }, (_, week) => Array.from({ length: 7 }, (_, i) => addDays(start, week * 7 + i)))
  const lastMonth = first.slice(0, 7) >= latest.slice(0, 7)

  function close() {
    panel.current?.hidePopover?.()
    setOpen(false)
    input.current?.focus()
  }

  function pick(iso: string) {
    onChange(iso)
    close()
  }

  function onGridKey(event: KeyboardEvent) {
    const weekday = (parse(day).getUTCDay() - text.weekStart + 7) % 7
    const to = {
      ArrowLeft: () => addDays(day, -1),
      ArrowRight: () => addDays(day, 1),
      ArrowUp: () => addDays(day, -7),
      ArrowDown: () => addDays(day, 7),
      Home: () => addDays(day, -weekday),
      End: () => addDays(day, 6 - weekday),
      PageUp: () => addMonths(day, event.shiftKey ? -12 : -1),
      PageDown: () => addMonths(day, event.shiftKey ? 12 : 1),
    }[event.key]
    if (!to) return
    event.preventDefault()
    move(to())
    requestAnimationFrame(focusDay)
  }

  return (
    <div className="date-input">
      {/* eslint-disable-next-line no-restricted-syntax -- the one place that wraps it */}
      <input {...control} ref={input} type="date" value={value} min={`${FIRST_YEAR}-01-01`} max={max} disabled={disabled}
        onChange={(event) => onChange(event.target.value)} />
      <button type="button" className="date-input__open" popoverTarget={panelId} disabled={disabled}
        aria-label={text.open} aria-haspopup="dialog" aria-expanded={open}>
        <CalendarDays aria-hidden="true" focusable="false" size={16} />
      </button>
      <div ref={panel} id={panelId} popover="auto" role="dialog" aria-label={text.open} className="date-input__panel"
        onBeforeToggle={(event: ToggleEvent<HTMLDivElement>) => {
          if (event.target !== event.currentTarget) return // a month or year list inside
          const opening = event.newState === 'open'
          if (opening) setDay(clamp(value || today()))
          setOpen(opening)
        }}
        onToggle={(event: ToggleEvent<HTMLDivElement>) => {
          if (event.target === event.currentTarget && event.newState === 'open') focusDay()
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation() // the dialog around the field stays open
          close()
        }}>
        {open && (
          <>
            <div className="date-input__header">
              <button type="button" aria-label={text.previous} disabled={first <= `${FIRST_YEAR}-01-01`} onClick={() => move(addMonths(day, -1))}>
                <ChevronLeft aria-hidden="true" focusable="false" size={16} />
              </button>
              <Select aria-label={text.month} value={month} onChange={(event) => move(addMonths(day, Number(event.target.value) - month))}>
                {Array.from({ length: 12 }, (_, i) => {
                  const iso = `${year}-${String(i + 1).padStart(2, '0')}-01`
                  return <option key={i} value={i} disabled={iso > latest}>{name(iso, { month: 'long' })}</option>
                })}
              </Select>
              <Select aria-label={text.year} value={year} onChange={(event) => move(addMonths(day, (Number(event.target.value) - year) * 12))}>
                {Array.from({ length: Number(latest.slice(0, 4)) - FIRST_YEAR + 1 }, (_, i) => Number(latest.slice(0, 4)) - i)
                  .map((option) => <option key={option} value={option}>{option}</option>)}
              </Select>
              <button type="button" aria-label={text.next} disabled={lastMonth} onClick={() => move(addMonths(day, 1))}>
                <ChevronRight aria-hidden="true" focusable="false" size={16} />
              </button>
            </div>
            <table role="grid" aria-label={name(day, { month: 'long', year: 'numeric' })} onKeyDown={onGridKey}>
              <thead>
                <tr>
                  {weeks[0].map((iso) => (
                    <th key={iso} scope="col" abbr={name(iso, { weekday: 'long' })}>{name(iso, { weekday: 'short' }).slice(0, 2)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {weeks.map((week) => (
                  <tr key={week[0]}>
                    {week.map((iso) => (
                      <td key={iso} aria-selected={iso === value}>
                        <button type="button" tabIndex={iso === day ? 0 : -1} disabled={iso > latest || iso < `${FIRST_YEAR}-01-01`}
                          aria-label={name(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                          aria-current={iso === today() ? 'date' : undefined}
                          className={iso.slice(0, 7) === day.slice(0, 7) ? undefined : 'is-outside'}
                          onClick={() => pick(iso)}>
                          {Number(iso.slice(8))}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="date-input__footer">
              <button type="button" disabled={!value} onClick={() => pick('')}>{text.clear}</button>
              <button type="button" disabled={today() > latest} onClick={() => pick(today())}>{text.today}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
