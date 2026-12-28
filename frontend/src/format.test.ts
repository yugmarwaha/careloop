import { describe, expect, it } from 'vitest'
import { formatDate, initials, shortName } from './format'

describe('formatDate', () => {
  it("reads a date with no time as that calendar day in every time zone", () => {
    for (const [iso, shown] of [
      ['2026-10-02', '2 Oct 2026'],
      ['2026-01-01', '1 Jan 2026'],
      ['2026-12-31', '31 Dec 2026'],
    ] as const) {
      expect(formatDate(iso)).toBe(shown)
    }
  })
})

describe('shortName', () => {
  it("handles full and abbreviated names", () => {
    for (const [full, short] of [
      ['Priya Nair', 'P. Nair'],
      ['Dr. Priya Nair', 'P. Nair'],
      ['Dr Nair', 'D. Nair'],
      ['  Nkem   Okafor ', 'N. Okafor'],
      ['Admin', 'Admin'],
    ] as const) {
      expect(shortName(full)).toBe(short)
    }
  })
})

describe('initials', () => {
  it("handles full and abbreviated names", () => {
    for (const [full, letters] of [
      ['Priya Nair', 'PN'],
      ['Dr. Priya Nair', 'PN'],
      ['Maria José da Silva', 'MS'],
      ['  nkem   okafor ', 'NO'],
      ['Admin', 'A'],
      ['Christopher Alexander Montgomery III', 'CM'],
      ['Dr. Ana Ortiz Jr.', 'AO'],
      ['🦊 Fox', '🦊F'],
      ['', ''],
    ] as const) {
      expect(initials(full)).toBe(letters)
    }
  })
})
