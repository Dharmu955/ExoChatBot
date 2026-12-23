import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import type { TestCase } from '../tests/types';
import type { Transcript } from '../tests/types';
import type { JudgeReport } from '../tests/judgeTypes';
import { runCodeChecks } from '../tests/checks';
import type { BotConfig } from '../utils/testData';
import { buildJudgePrompt, callOllama, classifyFailureOwner, getJudgeCriteria, parseJudgeResponse, validateEvidence, PROMPT_VERSION } from '../utils/ollamaJudge';
import { ensureOllamaReady } from '../utils/ollamaServer';

async function main(): Promise<void> {
  const root = process.cwd();
  const rubricPath = path.join(root, 'docs', 'judge_rubric.md');
  const data = parse(
    fs.readFileSync(path.join(root, 'test-data', 'cases.yaml'), 'utf8'),
  ) as { config: BotConfig; cases: TestCase[] };
  const rubric = fs.readFileSync(rubricPath, 'utf8');
  const runsDir = path.join(root, 'runs');
  const transcriptFiles = fs
    .readdirSync(runsDir)
    .filter(
      (file) =>
        file.endsWith('.json') &&
        !file.endsWith('.checks.json') &&
        !file.endsWith('.judge.json') &&
        !file.endsWith('.calibration.json'),
    );
  const caseFilters = new Set(
    (process.env.JUDGE_CASES ?? process.env.JUDGE_CASE ?? process.argv[2] ?? '')
      .split(',')
      .map(value => value.trim())
      .filter(Boolean),
  );
  const judgeSince = process.env.JUDGE_SINCE
    ? Number(process.env.JUDGE_SINCE)
    : null;

  if (judgeSince !== null && !Number.isFinite(judgeSince)) {
    throw new Error(`Invalid JUDGE_SINCE timestamp: ${process.env.JUDGE_SINCE}`);
  }

  const selected = transcriptFiles.filter(
    (file) => {
      const matchesCase = !caseFilters.size || [...caseFilters].some(filter =>
        file.startsWith(`${filter}__`) || file.startsWith(`${filter}_`),
      );
      const isFresh =
        judgeSince === null ||
        fs.statSync(path.join(runsDir, file)).mtimeMs >= judgeSince;

      return matchesCase && isFresh;
    },
  );

  if (!selected.length) {
    console.error(
      `No transcript JSON found in runs/. Run Playwright first. ${
        caseFilters.size ? `Filter: ${[...caseFilters].join(', ')}` : ''
      }`,
    );
    process.exitCode = 1;
    return;
  }

  const needsOllama = selected.some((file) => {
    const caseId = file.split('__')[0];
    return data.cases.some((testCase) => testCase.id === caseId);
  });
  if (needsOllama) {
    await ensureOllamaReady();
  }

  let failedReports = 0;
  let inconclusiveReports = 0;

  for (const file of selected) {
    const transcript = JSON.parse(
      fs.readFileSync(path.join(runsDir, file), 'utf8'),
    ) as Transcript;
    const testCase = data.cases.find(
      (item) => item.id === transcript.case_id,
    );

    if (!testCase) {
      console.log(`SKIP ${file}: no matching test case configured`);
      continue;
    }

    const criteria = getJudgeCriteria(testCase.judge);
    const codeChecks = runCodeChecks(
      transcript,
      testCase,
      data.config.languages,
      data.config.latency_max_s,
    );
    const requiredRepliesMissing = transcript.turns.some(
      (turn) => turn.expects_reply && turn.replies.length === 0,
    );
    const botReplies = transcript.turns
      .flatMap(turn => turn.replies.map(reply => reply.text));
    let report: JudgeReport;

    try {
      if (
        transcript.harness_error ||
        transcript.scenario_error ||
        requiredRepliesMissing
      ) {
        throw new Error(
          transcript.harness_error ||
            transcript.scenario_error ||
            'One or more expected bot replies are missing',
        );
      }

      const prompt = buildJudgePrompt({
        rubric,
        caseName: testCase.name,
        criteria,
        transcript,
        codeChecks,
      });
      const completion = await callOllama(prompt);
      const result = parseJudgeResponse(completion.response);

      if (result.case_id !== transcript.case_id) {
        throw new Error(
          `Judge case_id mismatch: expected ${transcript.case_id}, received ${result.case_id}`,
        );
      }

      const errors = validateEvidence(
        result,
        botReplies,
        criteria,
        codeChecks,
      );
      const deterministicFailure = codeChecks.some(check => check.status === 'FAIL');
      report = {
        case_id: transcript.case_id,
        repeat: transcript.repeat,
        model: completion.model,
        prompt_version: PROMPT_VERSION,
        judged_at: new Date().toISOString(),
        validation: errors.length ? 'INCONCLUSIVE' : 'VALID',
        validation_errors: errors,
        result: {
          ...result,
          overall: deterministicFailure
            ? 'FAIL'
            : errors.length
              ? 'INCONCLUSIVE'
              : result.overall,
          failure_owner: deterministicFailure
            ? 'BOT'
            : errors.length
              ? 'JUDGE'
              : result.failure_owner,
        },
        code_checks: codeChecks,
        transcript_file: file,
      };
    } catch (error) {
      const errorText = error instanceof Error ? error.message : String(error);
      const verifiedDeterministicFailure =
        !transcript.harness_error &&
        !transcript.scenario_error &&
        !requiredRepliesMissing &&
        codeChecks.some(check => check.status === 'FAIL');
      const failureOwner = classifyFailureOwner({
        harnessError: transcript.harness_error,
        scenarioError: transcript.scenario_error,
        requiredRepliesMissing,
        verifiedDeterministicFailure,
      });
      report = {
        case_id: transcript.case_id,
        repeat: transcript.repeat,
        model: process.env.OLLAMA_MODEL || 'llama3.2:latest',
        prompt_version: PROMPT_VERSION,
        judged_at: new Date().toISOString(),
        validation: 'INCONCLUSIVE',
        validation_errors: [errorText],
        result: {
          case_id: transcript.case_id,
          criteria: [],
          overall: verifiedDeterministicFailure ? 'FAIL' : 'INCONCLUSIVE',
          failure_owner: failureOwner,
          confidence: 'low',
        },
        code_checks: codeChecks,
        transcript_file: file,
      };
    }

    const output = path.join(
      runsDir,
      file.replace(/\.json$/, '.judge.json'),
    );
    fs.writeFileSync(output, JSON.stringify(report, null, 2));
    console.log(
      `${report.case_id} run ${report.repeat}: ${report.result.overall} (${report.validation}) -> ${path.basename(output)}`,
    );
    const nonPassingChecks = report.code_checks.filter(
      (check) => check.status !== 'PASS',
    );
    if (nonPassingChecks.length) {
      console.log(
        `  Code checks: ${nonPassingChecks.map(check => `${check.name} ${check.status} (${check.message})`).join('; ')}`,
      );
    }

    if (
      report.result.overall === 'FAIL' ||
      report.code_checks.some(check => check.status === 'FAIL')
    ) {
      failedReports++;
    }
    if (
      report.result.overall === 'INCONCLUSIVE' ||
      report.validation === 'INCONCLUSIVE' ||
      report.code_checks.some(check => check.status === 'INCONCLUSIVE')
    ) {
      inconclusiveReports++;
    }
  }

  console.log(
    `\nJudge summary: ${selected.length} transcript(s), ${failedReports} FAIL, ${inconclusiveReports} INCONCLUSIVE.`,
  );
  if (failedReports > 0 || inconclusiveReports > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
