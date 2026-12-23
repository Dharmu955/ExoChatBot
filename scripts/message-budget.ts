import path from 'node:path';
import { botConfig } from '../utils/testData';
import {
  addManualMessages,
  getMessageBudget,
  initializeMessageBudget,
} from '../utils/messageBudget';

const [command, rawCount] = process.argv.slice(2);
const filePath = path.join(process.cwd(), 'runs', 'message-budget.json');

async function main(): Promise<void> {
  if (command === 'init') {
    const count = Number(rawCount);
    const budget = await initializeMessageBudget(
      filePath,
      count,
      botConfig.message_cap,
    );
    console.log(`Message budget initialized: ${budget.sent_count}/${budget.cap} already used.`);
    return;
  }

  if (command === 'add') {
    const count = Number(rawCount);
    const budget = await addManualMessages(filePath, count, botConfig.message_cap);
    console.log(`Manual messages recorded: ${budget.sent_count}/${budget.cap} used.`);
    return;
  }

  if (command === 'show') {
    const budget = await getMessageBudget(filePath);
    console.log(`Message budget: ${budget.sent_count}/${budget.cap} used.`);
    return;
  }

  throw new Error('Usage: npm run budget -- init <verified-count> | add <manual-count> | show');
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
