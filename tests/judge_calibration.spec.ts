import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { parse } from 'yaml';
import type { BotConfig } from '../utils/testData';
import type { TestCase, Transcript } from './types';
import { runCodeChecks } from './checks';
import {
  buildJudgePrompt,
  callOllama,
  getJudgeCriteria,
  parseJudgeResponse,
  validateEvidence,
} from '../utils/ollamaJudge';
import { ensureOllamaReady } from '../utils/ollamaServer';

type HumanLabel = {
  transcript_file: string;
  human_label: 'PASS' | 'FAIL';
  reviewer: string;
  reviewed_at: string;
};

type CalibrationData = {
  repeats: number;
  cases: HumanLabel[];
};

type CalibrationRun = {
  case_id: string;
  sample_id: string;
  repeat: number;
  expected: 'PASS' | 'FAIL';
  actual: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
  errors: string[];
};

test('Ollama judge calibration against human-reviewed transcripts', async () => {
  test.skip(
    process.env.JUDGE_CALIBRATION !== '1',
    'Opt in with npm run judge:calibration; calibration uses local Ollama only.',
  );

  const root = process.cwd();
  const calibrationPath = path.join(root, 'test-data', 'judge-calibration.json');
  const calibration = JSON.parse(
    fs.readFileSync(calibrationPath, 'utf8'),
  ) as CalibrationData;
  if (!Number.isInteger(calibration.repeats) || calibration.repeats < 2) {
    throw new Error('CALIBRATION_REPEATS_INVALID: configure at least two judge runs.');
  }
  if (!Array.isArray(calibration.cases) || calibration.cases.length === 0) {
    throw new Error(
      'CALIBRATION_LABELS_MISSING: add human-reviewed transcript labels before running calibration.',
    );
  }
  await ensureOllamaReady();

  const configData = parse(
    fs.readFileSync(path.join(root, 'test-data', 'cases.yaml'), 'utf8'),
  ) as { config: BotConfig; cases: TestCase[] };
  const rubric = fs.readFileSync(
    path.join(root, 'docs', 'judge_rubric.md'),
    'utf8',
  );
  const transcriptFiles = new Set<string>();
  const runs: CalibrationRun[] = [];

  for (const label of calibration.cases) {
    if (
      typeof label.transcript_file !== 'string' ||
      path.basename(label.transcript_file) !== label.transcript_file ||
      !['PASS', 'FAIL'].includes(label.human_label) ||
      typeof label.reviewer !== 'string' ||
      !label.reviewer.trim() ||
      typeof label.reviewed_at !== 'string' ||
      !Number.isFinite(Date.parse(label.reviewed_at))
    ) {
      throw new Error(
        `CALIBRATION_LABEL_INVALID: ${JSON.stringify(label)} must include a local transcript filename, reviewer and valid review date.`,
      );
    }
    if (transcriptFiles.has(label.transcript_file)) {
      throw new Error(`CALIBRATION_DUPLICATE_TRANSCRIPT: ${label.transcript_file}`);
    }
    transcriptFiles.add(label.transcript_file);

    const transcriptPath = path.join(root, 'runs', label.transcript_file);
    if (!fs.existsSync(transcriptPath)) {
      throw new Error(`CALIBRATION_TRANSCRIPT_MISSING: ${transcriptPath}`);
    }
    const transcript = JSON.parse(
      fs.readFileSync(transcriptPath, 'utf8'),
    ) as Transcript;
    const testCase = configData.cases.find(item => item.id === transcript.case_id);
    if (!testCase || testCase.manual) {
      throw new Error(`CALIBRATION_CASE_UNKNOWN: ${transcript.case_id}`);
    }

    const codeChecks = runCodeChecks(
      transcript,
      testCase,
      configData.config.languages,
      configData.config.latency_max_s,
    );
    const criteria = getJudgeCriteria(testCase.judge);
    const botReplies = transcript.turns.flatMap(
      turn => turn.replies.map(reply => reply.text),
    );
    const incompleteReason = transcript.harness_error ||
      transcript.scenario_error ||
      (transcript.turns.some(turn => turn.expects_reply && !turn.replies.length)
        ? 'One or more expected bot replies are missing'
        : null);

    for (let repeat = 1; repeat <= calibration.repeats; repeat++) {
      let actual: CalibrationRun['actual'] = 'INCONCLUSIVE';
      let errors: string[] = incompleteReason ? [incompleteReason] : [];
      try {
        if (incompleteReason) {
          throw new Error(incompleteReason);
        }
        const completion = await callOllama(buildJudgePrompt({
          rubric,
          caseName: testCase.name,
          criteria,
          transcript,
          codeChecks,
        }));
        const judgeResult = parseJudgeResponse(completion.response);
        if (judgeResult.case_id !== transcript.case_id) {
          throw new Error(
            `JUDGE_CASE_MISMATCH: expected ${transcript.case_id}, received ${judgeResult.case_id}`,
          );
        }
        errors = validateEvidence(judgeResult, botReplies, criteria, codeChecks);
        if (codeChecks.some(check => check.status === 'FAIL')) {
          actual = 'FAIL';
        } else if (!errors.length && judgeResult.overall !== 'INCONCLUSIVE') {
          actual = judgeResult.overall;
        }
      } catch (error) {
        errors = [error instanceof Error ? error.message : String(error)];
      }

      runs.push({
        case_id: transcript.case_id,
        sample_id: label.transcript_file,
        repeat,
        expected: label.human_label,
        actual,
        errors,
      });
    }
  }

  const truePositives = runs.filter(run => run.expected === 'FAIL' && run.actual === 'FAIL').length;
  const falsePositives = runs.filter(run => run.expected === 'PASS' && run.actual === 'FAIL').length;
  const falseNegatives = runs.filter(run => run.expected === 'FAIL' && run.actual !== 'FAIL').length;
  const correct = runs.filter(run => run.expected === run.actual).length;
  const sampleIds = [...new Set(runs.map(run => run.sample_id))];
  const consistentSamples = sampleIds.filter(sampleId => {
    const verdicts = new Set(runs.filter(run => run.sample_id === sampleId).map(run => run.actual));
    return verdicts.size === 1;
  }).length;
  const metrics = {
    total_runs: runs.length,
    correct,
    accuracy: correct / runs.length,
    precision: truePositives + falsePositives
      ? truePositives / (truePositives + falsePositives)
      : null,
    recall: truePositives + falseNegatives
      ? truePositives / (truePositives + falseNegatives)
      : null,
    consistency: consistentSamples / sampleIds.length,
  };
  const reportPath = path.join(
    root,
    'runs',
    `judge_calibration__${new Date().toISOString().replace(/[:.]/g, '-')}.calibration.json`,
  );
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify({ metrics, runs }, null, 2));
  console.log(`Judge calibration: ${JSON.stringify(metrics)} -> ${reportPath}`);
  expect(metrics.total_runs).toBeGreaterThan(0);
});
