import { chromium, test as base, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { WhatsAppPage } from '../pages/WhatsAppPage';
import { botConfig } from '../utils/testData';
import { getMessageBudget } from '../utils/messageBudget';

type TestFixtures = {
  whatsapp: WhatsAppPage;
};

type WorkerFixtures = {
  authenticatedContext: BrowserContext;
};

type SessionStorageState = {
  origin: string;
  entries: Record<string, string>;
};

export const test = base.extend<TestFixtures, WorkerFixtures>({
  authenticatedContext: [
    async ({}, use, workerInfo) => {
      await getMessageBudget(path.resolve('runs', 'message-budget.json'));

      const profile = path.resolve('.wa-session');
      const sessionStoragePath = path.resolve('session-storage.json');
      if (!fs.existsSync(profile)) {
        throw new Error(
          'WhatsApp profile is missing. Run npm run login, scan the QR code, and close its browser before testing.',
        );
      }
      if (!fs.existsSync(sessionStoragePath)) {
        throw new Error(
          'Session storage is missing. Run npm run login with the intended spare WhatsApp account first.',
        );
      }

      const sessionStorage = JSON.parse(
        fs.readFileSync(sessionStoragePath, 'utf8'),
      ) as SessionStorageState;
      const context = await chromium.launchPersistentContext(profile, {
        channel: 'chrome',
        headless: workerInfo.project.use.headless !== false,
        viewport: null,
        args: ['--force-device-scale-factor=1', '--start-maximized'],
      });

      await context.addInitScript(
        ({ origin, entries }: SessionStorageState) => {
          if (window.location.origin !== origin) {
            return;
          }

          for (const [key, value] of Object.entries(entries)) {
            window.sessionStorage.setItem(key, value);
          }
        },
        sessionStorage,
      );

      try {
        await use(context);
      } finally {
        await context.close();
      }
    },
    { scope: 'worker' },
  ],

  whatsapp: async ({ authenticatedContext }, use) => {
    const page =
      authenticatedContext.pages()[0] ?? await authenticatedContext.newPage();
    await use(
      new WhatsAppPage(
        page,
        botConfig.min_gap_s,
        botConfig.reply_timeout_s * 1000,
        botConfig.message_cap,
        botConfig.reply_quiet_s * 1000,
      ),
    );
    await page.close();
  },
});

export { expect } from '@playwright/test';
