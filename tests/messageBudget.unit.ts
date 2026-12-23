import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addManualMessages,
  getMessageBudget,
  initializeMessageBudget,
  sendWithMessageBudget,
} from '../utils/messageBudget';

async function verifiesPersistentBudgetAndHardStop(): Promise<void> {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'exo-message-budget-'));
  const filePath = path.join(tempDirectory, 'message-budget.json');
  const uninitializedPath = path.join(tempDirectory, 'uninitialized.json');
  let sendCount = 0;

  try {
    await assert.rejects(
      sendWithMessageBudget(
        uninitializedPath,
        3,
        0,
        async () => undefined,
        async () => { sendCount++; },
      ),
      /MESSAGE_BUDGET_UNINITIALIZED/,
    );
    assert.equal(sendCount, 0, 'An unknown baseline must block sending before initialization.');

    await initializeMessageBudget(filePath, 1, 3);
    await assert.rejects(
      initializeMessageBudget(filePath, 0, 3),
      /MESSAGE_BUDGET_ALREADY_INITIALIZED/,
    );
    await addManualMessages(filePath, 1, 3);
    await sendWithMessageBudget(
      filePath,
      3,
      0,
      async () => undefined,
      async () => { sendCount++; },
    );

    await assert.rejects(
      sendWithMessageBudget(
        filePath,
        3,
        0,
        async () => undefined,
        async () => { sendCount++; },
      ),
      /MESSAGE_BUDGET_EXCEEDED/,
    );
    assert.equal(sendCount, 1, 'A send beyond the shared cap must never be attempted.');
    assert.equal((await getMessageBudget(filePath)).sent_count, 3);
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
}

void verifiesPersistentBudgetAndHardStop()
  .then(() => console.log('Message-budget checks passed.'))
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
