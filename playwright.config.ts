import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: {
    baseURL: 'http://127.0.0.1:3051',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: 'uv run --frozen --no-cache uvicorn server.main:app --port 3051',
    url: 'http://127.0.0.1:3051/',
    env: { SAATHI_DB_PATH: '.data/browser-tests.sqlite3' },
  },
})
