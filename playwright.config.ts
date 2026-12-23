import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 180_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1, // Required: one WhatsApp account + global 5-second send spacing.
  retries: 0, // Live AI output is nondeterministic; retries hide real failure evidence.
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { browserName: 'chromium', channel: 'chrome', headless: true, trace: 'retain-on-failure' },
});
