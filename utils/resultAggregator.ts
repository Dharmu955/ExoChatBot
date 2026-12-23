import fs from 'node:fs';
import path from 'node:path';
import type { CheckResult } from '../tests/checks';
import type { JudgeReport } from '../tests/judgeTypes';
import type { Transcript } from '../tests/types';

export type RunVerdict = 'PASS' | 'FAIL' | 'WARN' | 'INCONCLUSIVE';

export type RunEvidence = {
  transcript: Transcript;
  checks?: CheckResult[];
  judge?: JudgeReport;
};

export type CaseSummary = {
  case_id: string;
  runs: number;
  pass: number;
  fail: number;
  warn: number;
  inconclusive: number;
  pass_rate: number;
};

export type ResultSummary = {
  total_runs: number;
  pass: number;
  fail: number;
  warn: number;
  inconclusive: number;
  pass_rate: number;
  cases: CaseSummary[];
};

export function classifyRun(evidence: RunEvidence): RunVerdict {
  const { transcript, checks, judge } = evidence;
  if (transcript.harness_error || transcript.scenario_error || !checks || !judge) {
    return 'INCONCLUSIVE';
  }
  if (checks.some(check => check.status === 'FAIL')) {
    return 'FAIL';
  }
  if (checks.some(check => check.status === 'INCONCLUSIVE')) {
    return 'INCONCLUSIVE';
  }
  if (judge.validation !== 'VALID' || judge.result.overall === 'INCONCLUSIVE') {
    return 'INCONCLUSIVE';
  }
  if (judge.result.overall === 'FAIL') {
    return 'FAIL';
  }
  if (
    checks.some(check => check.status === 'WARN') ||
    judge.result.criteria.some(criterion => criterion.verdict === 'WARN')
  ) {
    return 'WARN';
  }
  return 'PASS';
}

export function aggregateRuns(evidence: RunEvidence[]): ResultSummary {
  const cases = new Map<string, RunVerdict[]>();
  const verdicts = evidence.map(run => {
    const verdict = classifyRun(run);
    const caseRuns = cases.get(run.transcript.case_id) ?? [];
    caseRuns.push(verdict);
    cases.set(run.transcript.case_id, caseRuns);
    return verdict;
  });

  const count = (values: RunVerdict[], verdict: RunVerdict) =>
    values.filter(value => value === verdict).length;
  const pass = count(verdicts, 'PASS');

  return {
    total_runs: verdicts.length,
    pass,
    fail: count(verdicts, 'FAIL'),
    warn: count(verdicts, 'WARN'),
    inconclusive: count(verdicts, 'INCONCLUSIVE'),
    pass_rate: verdicts.length ? pass / verdicts.length : 0,
    cases: [...cases.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([caseId, caseVerdicts]) => {
        const casePass = count(caseVerdicts, 'PASS');
        return {
          case_id: caseId,
          runs: caseVerdicts.length,
          pass: casePass,
          fail: count(caseVerdicts, 'FAIL'),
          warn: count(caseVerdicts, 'WARN'),
          inconclusive: count(caseVerdicts, 'INCONCLUSIVE'),
          pass_rate: casePass / caseVerdicts.length,
        };
      }),
  };
}

function readJson<T>(filePath: string): T {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch (error) {
    throw new Error(
      `RESULT_AGGREGATION_INVALID_JSON: ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

function validateChecks(value: unknown, filePath: string): asserts value is CheckResult[] {
  if (!Array.isArray(value) || value.some(check =>
    !check ||
    typeof check.name !== 'string' ||
    !['PASS', 'FAIL', 'WARN', 'INCONCLUSIVE'].includes(check.status) ||
    typeof check.message !== 'string',
  )) {
    throw new Error(`RESULT_AGGREGATION_INVALID_CHECKS: ${filePath}`);
  }
}

function validateJudge(value: unknown, filePath: string): asserts value is JudgeReport {
  const report = value as JudgeReport;
  if (
    !report ||
    typeof report.case_id !== 'string' ||
    !Number.isInteger(report.repeat) ||
    report.repeat < 1 ||
    !['VALID', 'INCONCLUSIVE'].includes(report.validation) ||
    !report.result ||
    !['PASS', 'FAIL', 'INCONCLUSIVE'].includes(report.result.overall) ||
    !Array.isArray(report.result.criteria) ||
    report.result.criteria.some(criterion =>
      !criterion ||
      !['PASS', 'FAIL', 'WARN', 'NA'].includes(criterion.verdict),
    ) ||
    !Array.isArray(report.validation_errors) ||
    report.validation_errors.some(error => typeof error !== 'string') ||
    !['BOT', 'HARNESS', 'WHATSAPP', 'JUDGE', 'INCONCLUSIVE', 'NONE'].includes(
      report.result.failure_owner,
    )
  ) {
    throw new Error(`RESULT_AGGREGATION_INVALID_JUDGE: ${filePath}`);
  }
}

export function aggregateSavedRuns(runsDirectory = 'runs'): ResultSummary {
  if (!fs.existsSync(runsDirectory)) {
    throw new Error(`RESULT_AGGREGATION_RUNS_MISSING: ${runsDirectory}`);
  }

  const transcriptFiles = fs.readdirSync(runsDirectory)
    .filter(file => /^[A-Za-z0-9-]+__\d+\.json$/.test(file))
    .sort();
  const evidence = transcriptFiles.map(file => {
    const basePath = path.join(runsDirectory, file);
    const transcript = readJson<Transcript>(basePath);
    if (
      typeof transcript.case_id !== 'string' ||
      !Number.isInteger(transcript.repeat) ||
      transcript.repeat < 1 ||
      !Array.isArray(transcript.turns)
    ) {
      throw new Error(`RESULT_AGGREGATION_INVALID_TRANSCRIPT: ${basePath}`);
    }

    const checksPath = basePath.replace(/\.json$/, '.checks.json');
    const judgePath = basePath.replace(/\.json$/, '.judge.json');
    let checks: CheckResult[] | undefined;
    if (fs.existsSync(checksPath)) {
      const parsedChecks = readJson<unknown>(checksPath);
      validateChecks(parsedChecks, checksPath);
      checks = parsedChecks;
    }
    let judge: JudgeReport | undefined;
    if (fs.existsSync(judgePath)) {
      const parsedJudge = readJson<unknown>(judgePath);
      validateJudge(parsedJudge, judgePath);
      judge = parsedJudge;
    }
    if (
      judge &&
      (
        judge.case_id !== transcript.case_id ||
        judge.repeat !== transcript.repeat ||
        judge.transcript_file !== file
      )
    ) {
      throw new Error(`RESULT_AGGREGATION_JUDGE_MISMATCH: ${judgePath}`);
    }
    return {
      transcript,
      checks,
      judge,
    };
  });

  return aggregateRuns(evidence);
}
