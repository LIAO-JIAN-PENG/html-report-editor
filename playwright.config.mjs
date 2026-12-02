import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests',
  timeout: 30000,
  workers: 4,
  reporter: 'line',
  use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
});
