import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:5197'

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  use: { channel: 'chromium', baseURL, reducedMotion: 'reduce' },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5197 --strictPort',
    url: baseURL,
  },
})
