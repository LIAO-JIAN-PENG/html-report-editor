import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests',
  timeout: 30000,
  workers: 4,
  reporter: 'line',
  webServer: { command: 'node scripts/serve.mjs', url: 'http://localhost:4173/package.json', reuseExistingServer: true },
  use: { browserName: 'chromium', viewport: { width: 1440, height: 900 }, baseURL: 'http://localhost:4173' },
});
