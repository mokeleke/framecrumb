import { defineConfig } from '@playwright/test'

// Concurrent test runs must not share a server that one of them will stop.
const port = Number(process.env.FRAMECRUMB_TEST_PORT || (12_000 + (process.pid % 30_000)))
process.env.FRAMECRUMB_TEST_PORT = String(port)
const baseURL = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.ts/,
  timeout: 60_000,
  workers: process.env.CI ? 2 : 3,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    baseURL,
    viewport: { width: 1440, height: 920 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node scripts/serve.mjs --port ' + port,
    url: baseURL + '/health',
    reuseExistingServer: false,
    timeout: 15_000,
  },
})
