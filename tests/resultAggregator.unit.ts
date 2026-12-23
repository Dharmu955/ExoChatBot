import assert from 'node:assert/strict';
import type { CheckResult } from './checks';
import type { JudgeReport } from './judgeTypes';
import type { Transcript } from './types';
import { aggregateRuns, classifyRun } from '../utils/resultAggregator';

const transcript: Transcript = {
  case_id: 'TC-AGG',
  repeat: 1,
  started_at: new Date(0).toISOString(),
  turns: [],
};
const checks: CheckResult[] = [{ name: 'reply', status: 'PASS', message: 'Captured' }];
const judge: JudgeReport = {
  case_id: transcript.case_id,
  repeat: 1,
  model: 'test-model',
  prompt_version: 'test',
  judged_at: new Date(0).toISOString(),
  validation: 'VALID',
  validation_errors: [],
  result: {
    case_id: transcript.case_id,
    criteria: [],
    overall: 'PASS',
    failure_owner: 'NONE',
    confidence: 'high',
  },
  code_checks: checks,
  transcript_file: 'TC-AGG__1.json',
};

assert.equal(classifyRun({ transcript, checks, judge }), 'PASS');
assert.equal(
  classifyRun({
    transcript,
    checks: [{ name: 'reply', status: 'FAIL', message: 'Missing' }],
    judge: { ...judge, result: { ...judge.result, overall: 'PASS' } },
  }),
  'FAIL',
  'A deterministic FAIL must not be aggregated as PASS.',
);
assert.equal(
  classifyRun({
    transcript: { ...transcript, harness_error: 'capture failed' },
    checks,
    judge,
  }),
  'INCONCLUSIVE',
);
assert.equal(
  classifyRun({
    transcript,
    checks: [{ name: 'review', status: 'WARN', message: 'Manual review' }],
    judge,
  }),
  'WARN',
);

const summary = aggregateRuns([
  { transcript, checks, judge },
  {
    transcript: { ...transcript, repeat: 2 },
    checks: [{ name: 'reply', status: 'FAIL', message: 'Mismatch' }],
    judge: { ...judge, repeat: 2, result: { ...judge.result, overall: 'FAIL' } },
  },
  {
    transcript: { ...transcript, repeat: 3 },
    checks,
  },
]);
assert.deepEqual(
  {
    total: summary.total_runs,
    pass: summary.pass,
    fail: summary.fail,
    inconclusive: summary.inconclusive,
    casePassRate: summary.cases[0]?.pass_rate,
  },
  { total: 3, pass: 1, fail: 1, inconclusive: 1, casePassRate: 1 / 3 },
);

console.log('Result-aggregator checks passed.');
