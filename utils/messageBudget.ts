import fs from 'node:fs';
import path from 'node:path';

export type MessageBudget = {
  cap: number;
  sent_count: number;
  last_sent_at: number;
};

const lockWaitMs = 100;
const lockTimeoutMs = 30_000;

function validateBudget(budget: MessageBudget, filePath: string): void {
  if (
    !Number.isInteger(budget.cap) ||
    budget.cap <= 0 ||
    !Number.isInteger(budget.sent_count) ||
    budget.sent_count < 0 ||
    budget.sent_count > budget.cap ||
    !Number.isFinite(budget.last_sent_at) ||
    budget.last_sent_at < 0
  ) {
    throw new Error(`MESSAGE_BUDGET_INVALID: malformed ledger at ${filePath}`);
  }
}

function readBudget(filePath: string): MessageBudget {
  if (!fs.existsSync(filePath)) {
    throw new Error(
      `MESSAGE_BUDGET_UNINITIALIZED: verify the existing message count, then run "npm run budget -- init <count>".`,
    );
  }

  let budget: MessageBudget;
  try {
    budget = JSON.parse(fs.readFileSync(filePath, 'utf8')) as MessageBudget;
  } catch (error) {
    throw new Error(
      `MESSAGE_BUDGET_INVALID: unable to read ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  validateBudget(budget, filePath);
  return budget;
}

function writeBudget(filePath: string, budget: MessageBudget): void {
  validateBudget(budget, filePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, JSON.stringify(budget, null, 2), { flag: 'wx' });
    fs.renameSync(temporaryPath, filePath);
  } finally {
    if (fs.existsSync(temporaryPath)) {
      fs.unlinkSync(temporaryPath);
    }
  }
}

async function acquireLock(filePath: string): Promise<() => void> {
  const lockPath = `${filePath}.lock`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const started = Date.now();

  while (true) {
    try {
      const descriptor = fs.openSync(lockPath, 'wx');
      fs.writeSync(descriptor, `${process.pid}\n`);
      return () => {
        fs.closeSync(descriptor);
        fs.unlinkSync(lockPath);
      };
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') {
        throw error;
      }
      if (Date.now() - started >= lockTimeoutMs) {
        throw new Error(
          `MESSAGE_BUDGET_LOCKED: ${lockPath} remained locked for ${lockTimeoutMs}ms; verify no test process is active before removing a stale lock.`,
        );
      }
      await new Promise(resolve => setTimeout(resolve, lockWaitMs));
    }
  }
}

async function withLock<T>(
  filePath: string,
  action: () => Promise<T> | T,
): Promise<T> {
  const release = await acquireLock(filePath);
  try {
    return await action();
  } finally {
    release();
  }
}

export async function initializeMessageBudget(
  filePath: string,
  alreadySent: number,
  cap: number,
): Promise<MessageBudget> {
  if (!Number.isInteger(cap) || cap <= 0) {
    throw new Error(`MESSAGE_BUDGET_CAP_INVALID: expected a positive integer, received ${cap}`);
  }
  if (!Number.isInteger(alreadySent) || alreadySent < 0 || alreadySent > cap) {
    throw new Error(`MESSAGE_BUDGET_START_INVALID: expected an integer from 0 to ${cap}, received ${alreadySent}`);
  }

  return withLock(filePath, () => {
    if (fs.existsSync(filePath)) {
      throw new Error(`MESSAGE_BUDGET_ALREADY_INITIALIZED: ${filePath}`);
    }
    const budget = {
      cap,
      sent_count: alreadySent,
      last_sent_at: alreadySent ? Date.now() : 0,
    };
    writeBudget(filePath, budget);
    return budget;
  });
}

export async function addManualMessages(
  filePath: string,
  count: number,
  configuredCap: number,
): Promise<MessageBudget> {
  if (!Number.isInteger(count) || count <= 0) {
    throw new Error(`MESSAGE_BUDGET_ADD_INVALID: expected a positive integer, received ${count}`);
  }
  if (!Number.isInteger(configuredCap) || configuredCap <= 0) {
    throw new Error(`MESSAGE_BUDGET_CAP_INVALID: expected a positive integer, received ${configuredCap}`);
  }

  return withLock(filePath, () => {
    const budget = readBudget(filePath);
    const cap = Math.min(configuredCap, budget.cap);
    if (budget.sent_count + count > cap) {
      throw new Error(
        `MESSAGE_BUDGET_EXCEEDED: adding ${count} would raise usage to ${budget.sent_count + count}/${cap}`,
      );
    }
    const updated = {
      ...budget,
      sent_count: budget.sent_count + count,
      last_sent_at: Date.now(),
    };
    writeBudget(filePath, updated);
    return updated;
  });
}

export async function getMessageBudget(filePath: string): Promise<MessageBudget> {
  return withLock(filePath, () => readBudget(filePath));
}

export async function sendWithMessageBudget(
  filePath: string,
  configuredCap: number,
  minimumGapMs: number,
  wait: (milliseconds: number) => Promise<void>,
  send: () => Promise<void>,
): Promise<MessageBudget> {
  if (!Number.isInteger(configuredCap) || configuredCap <= 0) {
    throw new Error(`MESSAGE_BUDGET_CAP_INVALID: expected a positive integer, received ${configuredCap}`);
  }
  if (!Number.isFinite(minimumGapMs) || minimumGapMs < 0) {
    throw new Error(`MESSAGE_BUDGET_GAP_INVALID: expected a non-negative duration, received ${minimumGapMs}`);
  }

  while (true) {
    const reservation = await withLock(filePath, async () => {
      const budget = readBudget(filePath);
      const cap = Math.min(configuredCap, budget.cap);
      if (budget.sent_count >= cap) {
        throw new Error(`MESSAGE_BUDGET_EXCEEDED: cap ${cap} reached`);
      }

      const remainingMs = minimumGapMs - (Date.now() - budget.last_sent_at);
      if (remainingMs > 0) {
        return { remainingMs, budget };
      }

      const reserved = {
        ...budget,
        sent_count: budget.sent_count + 1,
        last_sent_at: Date.now(),
      };
      writeBudget(filePath, reserved);
      try {
        await send();
      } finally {
        reserved.last_sent_at = Date.now();
        writeBudget(filePath, reserved);
      }
      return { remainingMs: 0, budget: reserved };
    });

    if (reservation.remainingMs <= 0) {
      return reservation.budget;
    }
    await wait(reservation.remainingMs);
  }
}
