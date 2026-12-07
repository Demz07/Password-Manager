import { defineConfig } from '@playwright/test';
import { browserOptions } from './scripts/browser.js';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 30000,
  workers: 1,
  use: {
    baseURL: 'http://localhost:3000/Password-Manager/',
    headless: true,
    launchOptions: await browserOptions(),
    // Do not record real vault data. Tests use synthetic credentials only.
    trace: 'off', screenshot: 'off', video: 'off',
  },
  webServer: { command: 'npm run dev', url: 'http://localhost:3000', reuseExistingServer: !process.env.CI },
});
