import { spawnSync } from 'node:child_process';
import { botConfig, testCases } from '../utils/testData';

type RunMode = 'all' | 'case' | 'top10';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function runNpm(npmCli: string, args: string[], env: NodeJS.ProcessEnv): number {
  const result = spawnSync(process.execPath, [npmCli, ...args], {
    env,
    stdio: 'inherit',
  });

  if (result.error) {
    console.error(`Failed to run npm ${args.join(' ')}: ${result.error.message}`);
    return 1;
  }

  if (result.signal) {
    console.error(`npm ${args.join(' ')} was stopped by ${result.signal}.`);
    return 1;
  }

  return result.status ?? 1;
}

function main(): void {
  const [mode, ...rawArgs] = process.argv.slice(2);
  const headed = rawArgs.includes('--headed');
  const args = rawArgs.filter((arg) => arg !== '--headed');
  const caseId = args[0];
  const validMode = mode === 'all' || mode === 'case' || mode === 'top10';

  if (
    !validMode ||
    args.length > 1 ||
    rawArgs.filter((arg) => arg === '--headed').length > 1
  ) {
    console.error(
      'Usage: npm run test:all [-- --headed] OR npm run test:case -- TC-001 [--headed] OR npm run test:repeat-top10',
    );
    process.exitCode = 1;
    return;
  }

  if (mode === 'case') {
    const testCase = testCases.find((item) => item.id === caseId);
    if (!testCase || testCase.manual) {
      console.error(`Unknown or manual test case: ${caseId ?? '(missing ID)'}`);
      process.exitCode = 1;
      return;
    }
  } else if (caseId) {
    console.error('Do not pass a case ID when running the full suite.');
    process.exitCode = 1;
    return;
  }

  if (mode === 'top10') {
    const topCases = botConfig.top10.map(id => testCases.find(item => item.id === id));
    const invalid = topCases.find((item, index) =>
      !item || item.manual || item.repeat !== 3 || botConfig.top10.indexOf(botConfig.top10[index]) !== index,
    );
    if (invalid || topCases.length !== 10) {
      console.error(
        'Top-10 configuration must contain 10 unique automated cases, each configured with repeat: 3.',
      );
      process.exitCode = 1;
      return;
    }
  }

  const npmCli = process.env.npm_execpath;
  if (!npmCli) {
    console.error('Run this command through npm, for example: npm run test:all');
    process.exitCode = 1;
    return;
  }

  const runEnv: NodeJS.ProcessEnv = {
    ...process.env,
    JUDGE_SINCE: String(Date.now()),
  };
  const playwrightArgs = ['run', 'test'];
  const playwrightOptions: string[] = headed ? ['--headed'] : [];

  if (mode === 'case' && caseId) {
    delete runEnv.JUDGE_CASES;
    runEnv.JUDGE_CASE = caseId;
    playwrightOptions.push('--grep', caseId);
    console.log(`Running test case ${caseId}${headed ? ' headed' : ''} and its judge validation.`);
  } else if (mode === 'top10') {
    const caseIds = botConfig.top10;
    const grep = caseIds.map(escapeRegExp).join('|');
    delete runEnv.JUDGE_CASE;
    runEnv.JUDGE_CASES = caseIds.join(',');
    playwrightOptions.push('--repeat-each=3', '--grep', grep);
    console.log(
      `Running the configured top 10 cases three times${headed ? ' headed' : ''} and judging each transcript.`,
    );
  } else {
    delete runEnv.JUDGE_CASE;
    delete runEnv.JUDGE_CASES;
    console.log(`Running all automated test cases${headed ? ' headed' : ''} and judge validation.`);
  }

  if (playwrightOptions.length) {
    playwrightArgs.push('--', ...playwrightOptions);
  }

  const playwrightStatus = runNpm(npmCli, playwrightArgs, runEnv);
  const judgeStatus = runNpm(npmCli, ['run', 'judge'], runEnv);

  console.log('\nCombined run summary:');
  console.log(`Playwright exit code: ${playwrightStatus}`);
  console.log(`Ollama judge exit code: ${judgeStatus}`);

  if (playwrightStatus !== 0 || judgeStatus !== 0) {
    process.exitCode = 1;
  }
}

main();
