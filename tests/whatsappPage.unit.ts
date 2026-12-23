import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { WhatsAppPage } from '../pages/WhatsAppPage';
import { getMessageBudget, initializeMessageBudget } from '../utils/messageBudget';

async function verifiesDelayedReplyChunksAreCaptured(): Promise<void> {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'exo-wa-page-'));
  const budgetPath = path.join(tempDirectory, 'message-budget.json');

  try {
    await initializeMessageBudget(budgetPath, 0, 270);
    const browser = await chromium.launch({ headless: true });

    try {
      const page = await browser.newPage();
      await page.setContent(`
        <meta http-equiv="Content-Security-Policy" content="script-src 'self'">
        <main id="main"></main>
        <footer><div contenteditable="true"></div></footer>
      `);
      await page.evaluate(() => document
        .querySelector('[contenteditable="true"]')
        ?.addEventListener('keydown', (event) => {
          if (!(event instanceof KeyboardEvent) || event.key !== 'Enter') {
            return;
          }
          event.preventDefault();

          const outgoing = document.createElement('div');
          outgoing.setAttribute('data-testid', 'conv-msg-outgoing');
          outgoing.setAttribute('data-id', 'outgoing');
          outgoing.innerText = 'Test message';
          document.querySelector('#main')?.appendChild(outgoing);

          window.setTimeout(() => {
            const message = document.createElement('div');
            message.setAttribute('data-testid', 'conv-msg-first');
            message.setAttribute('data-id', 'first');
            const preview = document.createElement('div');
            preview.innerText = 'Ingredients:\nRice\nInstructions:\n1. Rinse rice.';
            const hiddenInstructions = document.createElement('div');
            hiddenInstructions.hidden = true;
            hiddenInstructions.innerText = '2. Cook until tender.';
            const readMore = document.createElement('span');
            readMore.innerText = 'Read more';
            readMore.addEventListener('click', () => {
              hiddenInstructions.hidden = false;
              readMore.remove();
            });
            message.append(preview, hiddenInstructions, readMore);
            document.querySelector('#main')?.appendChild(message);
          }, 100);
          window.setTimeout(() => {
            const status = document.createElement('div');
            status.setAttribute('data-testid', 'conv-msg-status');
            status.innerText = 'Message delivered';
            document.querySelector('#main')?.appendChild(status);

            const message = document.createElement('div');
            message.setAttribute('data-testid', 'conv-msg-second');
            message.setAttribute('data-id', 'second');
            message.className = 'xscbp6u';
            message.innerText = 'Second reply part.';
            document.querySelector('#main')?.appendChild(message);
          }, 6_000);
        }));

      const whatsapp = new WhatsAppPage(page, 0, 20_000, 270, 10_000, budgetPath);
      const startedAt = Date.now();
      const turn = await whatsapp.sendMessage('Test message');
      const elapsedMs = Date.now() - startedAt;

      assert.equal(turn.replies.length, 2, 'Expected both bot reply parts to be captured.');
      assert.match(turn.replies[0].text, /2\. Cook until tender\./);
      assert.doesNotMatch(turn.replies[0].text, /Read more/);
      assert.equal(turn.replies[1].text, 'Second reply part.');
      assert.ok(
        Date.parse(turn.replies[1].received_at) - Date.parse(turn.replies[0].received_at) >= 5_000,
        'Expected each reply timestamp to reflect when its message appeared.',
      );
      assert.ok(
        turn.latency_s !== null && turn.latency_s < 1,
        `Expected reply latency to measure the first reply, received ${turn.latency_s}.`,
      );
      assert.ok(
        elapsedMs < 20_000,
        `Expected a stable reply to return before the 20-second timeout, received ${elapsedMs}ms.`,
      );

      const budget = await getMessageBudget(budgetPath);
      assert.equal(budget.sent_count, 1, 'Expected the test send to be charged to the shared budget.');
    } finally {
      await browser.close();
    }
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
}

async function verifiesExpectedContentWaitsPastStatusNotice(): Promise<void> {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'exo-wa-expected-content-'));
  const budgetPath = path.join(tempDirectory, 'message-budget.json');

  try {
    await initializeMessageBudget(budgetPath, 0, 270);
    const browser = await chromium.launch({ headless: true });

    try {
      const page = await browser.newPage();
      await page.setContent(`
        <main id="main"></main>
        <footer><div contenteditable="true"></div></footer>
      `);
      await page.evaluate(() => document
        .querySelector('[contenteditable="true"]')
        ?.addEventListener('keydown', (event) => {
          if (!(event instanceof KeyboardEvent) || event.key !== 'Enter') {
            return;
          }
          event.preventDefault();

          window.setTimeout(() => {
            const notice = document.createElement('div');
            notice.setAttribute('data-testid', 'conv-msg-status');
            notice.setAttribute('data-id', 'status');
            notice.innerText = "You're currently getting recipes in English.";
            document.querySelector('#main')?.appendChild(notice);
          }, 25);

          window.setTimeout(() => {
            const recipe = document.createElement('div');
            recipe.setAttribute('data-testid', 'conv-msg-recipe');
            recipe.setAttribute('data-id', 'recipe');
            recipe.innerText = 'Ingredients:\\nRice\\nInstructions:\\n1. Rinse rice.\\n2. Cook until tender.';
            document.querySelector('#main')?.appendChild(recipe);
          }, 350);
        }));

      const whatsapp = new WhatsAppPage(page, 0, 3_000, 270, 100, budgetPath);
      const turn = await whatsapp.sendMessage('Paneer butter masala for 4 people', true, ['Ingredients:']);

      assert.equal(
        turn.reply_completion_met,
        true,
        'Expected the reply wait to continue beyond a status notice until recipe content arrived.',
      );
      assert.ok(
        turn.replies.some(reply => reply.text.includes('Ingredients:')),
        'Expected the captured turn to include the recipe, not only the earlier status notice.',
      );
    } finally {
      await browser.close();
    }
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
}

void verifiesDelayedReplyChunksAreCaptured()
  .then(() => verifiesExpectedContentWaitsPastStatusNotice())
  .then(() => console.log('WhatsApp-page checks passed.'))
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
