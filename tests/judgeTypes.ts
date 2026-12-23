import type { Transcript } from './types';
import type { CheckResult } from './checks';

export type JudgeCriterionVerdict = 'PASS' | 'FAIL' | 'WARN' | 'NA';
export type JudgeOverall = 'PASS' | 'FAIL' | 'INCONCLUSIVE';
export interface JudgeCriterion {
  id: string;
  verdict: JudgeCriterionVerdict;
  evidence_quote: string;
  reason: string;
}
export interface JudgeResponse {
  case_id: string;
  criteria: JudgeCriterion[];
  overall: JudgeOverall;
  failure_owner: 'BOT' | 'HARNESS' | 'WHATSAPP' | 'JUDGE' | 'INCONCLUSIVE' | 'NONE';
  confidence: 'high' | 'medium' | 'low';
}
export interface JudgeReport {
  case_id: string;
  repeat: number;
  model: string;
  prompt_version: string;
  judged_at: string;
  validation: 'VALID' | 'INCONCLUSIVE';
  validation_errors: string[];
  result: JudgeResponse;
  code_checks: CheckResult[];
  transcript_file: string;
}
export type JudgeInput = {
  rubric: string;
  caseName: string;
  criteria: string[];
  transcript: Transcript;
  codeChecks: CheckResult[];
};
