/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The app calls the API at /api. In development Vite forwards /api to the FastAPI
// server; in Docker Compose, nginx in the web container does the same.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: process.env.API_URL ?? 'http://localhost:8000',
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    // Above the 10-second wait in test-setup.ts, so a slow lookup fails with Testing
    // Library's message, which names what was missing, not a bare timeout.
    testTimeout: 30000,
  },
})
