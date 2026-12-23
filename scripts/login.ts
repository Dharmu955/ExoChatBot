import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

async function main() {
  const profile = path.resolve('.wa-session');
  fs.mkdirSync(profile, { recursive: true });
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chrome',
    headless: false,
    viewport: null,
    args: ['--force-device-scale-factor=1', '--start-maximized'],
  });
  const page = context.pages()[0] ?? await context.newPage();
  try {
    await page.goto('https://web.whatsapp.com');
    console.log('Scan the QR code using the SPARE WhatsApp number. Waiting for chat list...');
    await page.locator('#pane-side').waitFor({ state: 'visible', timeout: 180_000 });

    const sessionStorageEntries = await page.evaluate(() => {
      const entries: Record<string, string> = {};

      for (let index = 0; index < window.sessionStorage.length; index++) {
        const key = window.sessionStorage.key(index);
        if (key !== null) {
          entries[key] = window.sessionStorage.getItem(key) ?? '';
        }
      }

      return entries;
    });

    fs.writeFileSync(
      'session-storage.json',
      JSON.stringify(
        {
          origin: new URL(page.url()).origin,
          entries: sessionStorageEntries,
        },
        null,
        2,
      ),
    );
    console.log('Login state saved in .wa-session and session-storage.json.');
  } catch (error) {
    console.error('WhatsApp login did not complete:', error);
    process.exitCode = 1;
  }

  console.log('Close this browser before running tests to release the shared profile.');
  await page.waitForEvent('close', { timeout: 0 });
}
main().catch(error => { console.error(error); process.exitCode = 1; });
