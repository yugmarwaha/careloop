import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Reads the colour tokens straight from tokens.css, so the test checks what ships.
// (Vitest stubs CSS imports, `?raw` included, so the file is read from disk.)
const here = dirname(fileURLToPath(import.meta.url))
const tokensCss = readFileSync(join(here, 'tokens.css'), 'utf8')

function hexColors(css: string): Record<string, string> {
  return Object.fromEntries([...css.matchAll(/--(color-[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]))
}

// The light colours sit in `:root`; dark mode overrides some of them in the block that
// starts at DARK. Dark is light with those overrides, which is what the browser applies,
// so a colour dark leaves alone (the paper, the chrome) is checked in both themes.
const DARK = ":root[data-theme='dark']"
const darkStart = tokensCss.indexOf(DARK)
const darkBlock = tokensCss.slice(darkStart, tokensCss.indexOf('}', darkStart))
const light = hexColors(tokensCss.slice(0, darkStart))
const darkOverrides = hexColors(darkBlock)
const themes = { light, dark: { ...light, ...darkOverrides } }

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// WCAG 2.1 AA: 4.5:1 for text (1.4.3), 3:1 for control edges and focus (1.4.11).
const TEXT = 4.5
const UI = 3

// Every pair the components draw (docs/mockups/redesign/proposal.md, section 2).
// A new token pairing belongs here.
const pairs: [foreground: string, background: string, minimum: number][] = [
  // Text on the neutral base.
  ...['color-page', 'color-surface', 'color-surface-subtle', 'color-row-hover', 'color-row-selected', 'color-risk-bg'].map(
    (bg): [string, string, number] => ['color-ink', bg, TEXT],
  ),
  ...['color-page', 'color-surface', 'color-surface-subtle', 'color-row-selected', 'color-risk-bg', 'color-ai-bg'].map(
    (bg): [string, string, number] => ['color-ink-muted', bg, TEXT],
  ),
  // The blue accent as link text and badge text, its hover, and text on it.
  ...['color-page', 'color-surface', 'color-surface-subtle', 'color-row-selected', 'color-accent-tint', 'color-risk-bg'].map(
    (bg): [string, string, number] => ['color-accent', bg, TEXT],
  ),
  ...['color-surface', 'color-row-selected', 'color-accent-tint'].map(
    (bg): [string, string, number] => ['color-accent-hover', bg, TEXT],
  ),
  ['color-on-accent', 'color-accent', TEXT],
  ['color-on-accent', 'color-accent-hover', TEXT],
  // The brand teal drawn on a surface (the light rail's "Loop", the sign-in focus line).
  ...['color-surface', 'color-page', 'color-surface-subtle'].map(
    (bg): [string, string, number] => ['color-brand-loop-ink', bg, TEXT],
  ),
  // The mark's heartbeat on a surface (the light rail, the sign-in card), a graphic.
  ...['color-surface', 'color-page', 'color-surface-subtle'].map(
    (bg): [string, string, number] => ['color-brand-beat', bg, UI],
  ),
  ['color-disabled-text', 'color-disabled-bg', TEXT],
  // Metadata and column labels.
  ...['color-page', 'color-surface', 'color-surface-subtle', 'color-row-hover', 'color-row-selected'].map(
    (bg): [string, string, number] => ['color-ink-subtle', bg, TEXT],
  ),
  // Words on the sidebar, at rest and on a hovered or current item.
  ...['color-chrome', 'color-chrome-tide', 'color-chrome-raised'].flatMap((bg): [string, string, number][] => [
    ['color-on-chrome', bg, TEXT],
    ['color-on-chrome-muted', bg, TEXT],
  ]),
  ['color-focus-on-chrome', 'color-chrome-raised', UI],
  // Chrome: one gradient from the sign-in backdrop's deep navy to the tide teal, so
  // everything drawn on it is checked against both ends (decision ymarwaha/031).
  ...['color-sign-in-deep', 'color-chrome-tide'].map((bg): [string, string, number] => ['color-on-chrome', bg, TEXT]),
  ['color-brand-loop', 'color-sign-in-deep', TEXT], // "Loop" in the top bar's wordmark
  ['color-brand-loop', 'color-chrome', TEXT], // the avatar's ring, and "Loop" on the darkest navy
  ['color-on-chrome', 'color-chrome', TEXT], // initials on the avatar
  // The primary button, at rest, under the pointer and pressed.
  ['color-on-primary', 'color-primary', TEXT],
  ['color-on-primary', 'color-primary-hover', TEXT],
  ['color-on-primary', 'color-primary-pressed', TEXT],
  ['color-sign-in-success', 'color-surface', TEXT], // the sign-in ticks and underlines
  ['color-sign-in-error', 'color-surface', TEXT], // the sign-in error line, marks and underlines
  // Each safety tone: its text on its tint and on white.
  ...['risk', 'caution', 'human', 'ai', 'neutral'].flatMap((tone): [string, string, number][] => [
    [`color-${tone}-text`, `color-${tone}-bg`, TEXT],
    [`color-${tone}-text`, 'color-surface', TEXT],
  ]),
  ['color-ai-text', 'color-row-selected', TEXT],
  ['color-ink', 'color-accent-tint', TEXT],
  ['color-ink-muted', 'color-accent-tint', TEXT],
  // The source page and its marks.
  ['color-paper-ink', 'color-paper', TEXT],
  ['color-paper-ink', 'color-mark', TEXT],
  ['color-paper-ink', 'color-mark-selected', TEXT],
  // Control edges, status edges and focus rings (3:1).
  ['color-border-control', 'color-surface', UI],
  ['color-border-control', 'color-page', UI],
  ['color-paper-rule', 'color-paper', UI], // the dotted underline under every quote
  ...['color-surface', 'color-page', 'color-surface-subtle', 'color-row-selected', 'color-accent-tint'].map(
    (bg): [string, string, number] => ['color-focus', bg, UI],
  ),
  ['color-accent', 'color-row-selected', UI], // the selected row's edge and tick
  ['color-ai-border', 'color-ai-bg', UI],
  ...['color-chrome', 'color-sign-in-deep', 'color-chrome-tide'].map(
    (bg): [string, string, number] => ['color-focus-on-chrome', bg, UI],
  ),
  // The current rail link's bar, on the bare chrome (decision ymarwaha/032).
  ...['color-sign-in-deep', 'color-chrome-tide'].map((bg): [string, string, number] => ['color-brand-loop', bg, UI]),
  ['color-risk-border', 'color-surface', UI],
  ['color-risk-border', 'color-risk-bg', UI],
  ['color-risk-strong', 'color-surface', UI],
  ['color-risk-strong', 'color-risk-bg', UI],
  ['color-caution-border', 'color-surface', UI],
  ['color-human-border', 'color-surface', UI],
  ['color-ai-border', 'color-surface', UI],
  ['color-neutral-border', 'color-surface', UI],
]

describe.each(Object.entries(themes))('%s colour tokens', (_theme, colors) => {
  it('meets the minimum contrast for every foreground and background pair', () => {
    for (const [fg, bg, minimum] of pairs) {
      expect(colors[fg], `--${fg} is missing from tokens.css`).toBeDefined()
      expect(colors[bg], `--${bg} is missing from tokens.css`).toBeDefined()
      expect.soft(contrast(colors[fg], colors[bg]), `--${fg} on --${bg}`).toBeGreaterThanOrEqual(minimum)
    }
  })
})

describe('colour tokens', () => {
  it('has a dark block that only overrides colours light defines', () => {
    expect(darkStart, `${DARK} is missing from tokens.css`).toBeGreaterThan(0)
    expect(Object.keys(darkOverrides).filter((name) => !(name in light))).toEqual([])
  })

  it('computes contrast the WCAG way', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21)
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
  })
})
