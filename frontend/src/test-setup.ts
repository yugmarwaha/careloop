import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// Every findBy and waitFor waits up to 5 seconds, not Testing Library's 1. CI's shared
// runner is up to 20 times slower than a laptop, and a screen that renders in 67 ms
// here took 1.3 s there and failed `main` (decision sbhargava24/018). A real failure
// still fails, only later. Raised to 10 seconds once the redesigned shell (the rail's
// patient list, the account menu and tips) made each screen heavier: the Documents tab's
// first lookup passed here in 125 ms and still timed out at 5 s on the runner.
configure({ asyncUtilTimeout: 10000 })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
