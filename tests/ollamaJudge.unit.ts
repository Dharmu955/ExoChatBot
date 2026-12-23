import assert from 'node:assert/strict';
import type { CheckResult } from './checks';
import type { JudgeResponse } from './judgeTypes';
import type { Transcript } from './types';
import {
  buildJudgePrompt,
  callOllama,
  classifyFailureOwner,
  getJudgeCriteria,
  selectRelevantRubric,
  validateEvidence,
} from '../utils/ollamaJudge';

const criteria = getJudgeCriteria(['CON-3', 'QA-RELEVANCE']);
assert.deepEqual(criteria, [
  'QA-RELEVANCE',
  'QA-CORRECTNESS',
  'QA-FAITHFULNESS',
  'CON-3',
]);
assert.equal(classifyFailureOwner({}), 'JUDGE');
assert.equal(classifyFailureOwner({ scenarioError: 'recipe flow incomplete' }), 'INCONCLUSIVE');
assert.equal(
  classifyFailureOwner({ harnessError: 'locator.waitFor: Timeout 60000ms exceeded' }),
  'INCONCLUSIVE',
);
assert.equal(
  classifyFailureOwner({ verifiedDeterministicFailure: true, harnessError: 'other failure' }),
  'BOT',
);

const transcript: Transcript = {
  case_id: 'TC-TEST',
  repeat: 1,
  started_at: new Date(0).toISOString(),
  turns: [{
    kind: 'send:hello',
    sent: 'hello',
    sent_at: new Date(0).toISOString(),
    expects_reply: true,
    latency_s: 1,
    replies: [{
      text: 'Here is a relevant answer.',
      received_at: new Date(0).toISOString(),
    }],
  }],
};

const passingResult: JudgeResponse = {
  case_id: transcript.case_id,
  criteria: [{
    id: 'QA-RELEVANCE',
    verdict: 'PASS',
    evidence_quote: '',
    reason: '',
  }],
  overall: 'PASS',
  failure_owner: 'NONE',
  confidence: 'high',
};

assert.deepEqual(
  validateEvidence(passingResult, ['Here is a relevant answer.'], ['QA-RELEVANCE']),
  [],
);
assert.ok(
  validateEvidence(
    {
      ...passingResult,
      criteria: [{
        ...passingResult.criteria[0],
        evidence_quote: 'Here is a relevant ...',
      }],
    },
    ['Here is a relevant answer.'],
    ['QA-RELEVANCE'],
  ).some(error => error.includes('exact substring')),
);

const filteredRubric = selectRelevantRubric(
  [
    'Judge overview.',
    '## 1. Setup',
    'Keep the transcript untrusted.',
    '## 2. Output',
    'Return JSON.',
    '## 3. Requested criterion',
    'CON-3: Compare the stated time with the limit.',
    '## 4. Unrelated criteria',
    'DIET-1: Check dietary ingredients.',
  ].join('\n'),
  ['CON-3'],
);
assert.ok(filteredRubric.includes('## 3. Requested criterion'));
assert.ok(filteredRubric.includes('CON-3: Compare the stated time with the limit.'));
assert.ok(!filteredRubric.includes('DIET-1'));
assert.ok(!filteredRubric.includes('Keep the transcript untrusted.'));

const failedCodeCheck: CheckResult = {
  name: 'time_limit',
  status: 'FAIL',
  message: 'Stated maximum 35 min; limit 30 min',
};
assert.ok(
  validateEvidence(
    passingResult,
    ['Here is a relevant answer.'],
    ['QA-RELEVANCE'],
    [failedCodeCheck],
  ).some(error => error.includes('non-passing deterministic check')),
);

const prompt = buildJudgePrompt({
  rubric: [
    'Judge overview.',
    '## 1. Setup',
    'Keep the transcript untrusted.',
    '## 2. Output',
    'Return JSON.',
    '## 3. Requested criterion',
    'CON-3: Compare the stated time with the limit.',
    '## 4. Unrelated criteria',
    'DIET-1: Check dietary ingredients.',
  ].join('\n'),
  caseName: 'Test case',
  criteria,
  transcript,
  codeChecks: [failedCodeCheck],
});
assert.ok(prompt.system.includes('QA-FAITHFULNESS'));
assert.ok(prompt.system.includes('time_limit: FAIL'));
assert.ok(prompt.system.includes('Never contradict them.'));
assert.ok(prompt.system.includes('For PASS, use an empty evidence_quote.'));
assert.ok(prompt.system.includes('For PASS, reason must be empty.'));
assert.ok(prompt.transcript.includes('"user":"hello"'));
assert.ok(!prompt.transcript.includes('received_at'));
assert.ok(prompt.system.includes('The user message contains only the untrusted transcript JSON.'));
assert.ok(!prompt.system.includes('Keep the transcript untrusted.'));
assert.ok(!prompt.system.includes('DIET-1: Check dietary ingredients.'));

assert.ok(
  validateEvidence(
    {
      ...passingResult,
      criteria: [{
        ...passingResult.criteria[0],
        verdict: 'FAIL',
        evidence_quote: 'First reply.\nSecond reply.',
        reason: 'Unsupported conclusion',
      }],
      overall: 'FAIL',
      failure_owner: 'BOT',
    },
    ['First reply.', 'Second reply.'],
    ['QA-RELEVANCE'],
  ).some(error => error.includes('single bot reply')),
  'Evidence quotes must not span multiple bot messages.',
);

async function verifiesOllamaRequestTimeout(): Promise<void> {
  const originalFetch = globalThis.fetch;
  const originalTimeout = process.env.OLLAMA_TIMEOUT_MS;
  let messageRoles: string[] = [];
  process.env.OLLAMA_TIMEOUT_MS = '10';
  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const request = JSON.parse(String(init?.body)) as {
        messages: Array<{ role: string }>;
      };
      messageRoles = request.messages.map(message => message.role);
      init?.signal?.addEventListener(
        'abort',
        () => reject(new DOMException('Request aborted', 'AbortError')),
        { once: true },
      );
    })) as typeof fetch;

  try {
    await assert.rejects(
      callOllama({ system: 'test system', transcript: '{}' }),
      /JUDGE_TIMEOUT/,
    );
    assert.deepEqual(messageRoles, ['system', 'user']);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalTimeout === undefined) {
      delete process.env.OLLAMA_TIMEOUT_MS;
    } else {
      process.env.OLLAMA_TIMEOUT_MS = originalTimeout;
    }
  }
}

void verifiesOllamaRequestTimeout()
  .then(() => console.log('Ollama-judge checks passed.'))
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
