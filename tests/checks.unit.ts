import assert from 'node:assert/strict';
import type { TestCase, Transcript } from './types';
import { runCodeChecks } from './checks';

const languages = { 1: { name: 'Hindi', script: 'devanagari' } };

function transcript(replies: string[]): Transcript {
  return {
    case_id: 'TC-CHECK',
    repeat: 1,
    started_at: new Date(0).toISOString(),
    turns: replies.map((text, index) => ({
      kind: `send:${index}`,
      sent: `request ${index}`,
      sent_at: new Date(index * 1000).toISOString(),
      expects_reply: true,
      latency_s: 1,
      replies: [{
        text,
        received_at: new Date(index * 1000 + 500).toISOString(),
      }],
    })),
  };
}

function check(
  caseTranscript: Transcript,
  configuration: TestCase['checks'],
): ReturnType<typeof runCodeChecks> {
  const testCase: TestCase = {
    id: caseTranscript.case_id,
    name: 'Check unit test',
    priority: 'P1',
    steps: [],
    checks: configuration,
  };
  return runCodeChecks(caseTranscript, testCase, languages, 30);
}

function completeRecipeReply(ingredient: string): string {
  return [
    'Ingredients:',
    ingredient,
    'Instructions:',
    '1. Prepare the ingredients.',
    '2. Cook until ready.',
  ].join('\n');
}

const scopedChecks = check(
  transcript([
    'Serves 2 people. Ready in 20 minutes.',
    'Serves four people. Ready in 40 minutes.',
  ]),
  [
    { type: 'servings', expected: 2 },
    { type: 'time_limit', minutes: 30 },
  ],
);
assert.equal(
  scopedChecks.find(item => item.name === 'servings')?.status,
  'FAIL',
  'An earlier serving count must not hide a mismatch in the latest recipe reply.',
);
assert.equal(
  scopedChecks.find(item => item.name === 'time_limit')?.status,
  'FAIL',
  'An earlier preparation time must not hide an over-limit latest recipe.',
);

const latestTimeCheck = check(
  transcript([
    'Time to prepare: 40 minutes total.',
    'Time to prepare: 20 minutes total.',
  ]),
  [{ type: 'time_limit', minutes: 30 }],
);
assert.equal(
  latestTimeCheck.find(item => item.name === 'time_limit')?.status,
  'PASS',
  'A previous recipe time must not override the time stated for the latest recipe.',
);

const componentTimeCheck = check(
  transcript(['Prep time: 20 minutes. Cooking time: 25 minutes.']),
  [{ type: 'time_limit', minutes: 30 }],
);
assert.equal(
  componentTimeCheck.find(item => item.name === 'time_limit')?.status,
  'FAIL',
  'Preparation and cooking components must be combined when no total is stated.',
);

const noTotalTimeCheck = check(
  transcript(['Cook the vegetables for 20 minutes, then serve.']),
  [{ type: 'time_limit', minutes: 30 }],
);
assert.equal(
  noTotalTimeCheck.find(item => item.name === 'time_limit')?.status,
  'INCONCLUSIVE',
  'A single cooking step must not be mistaken for the total preparation time.',
);

const missingLatestServing = check(
  transcript([
    'Serves 4 people.',
    'Here are ingredient ideas; no serving count is stated.',
  ]),
  [{ type: 'servings', expected: 4 }],
);
assert.equal(
  missingLatestServing.find(item => item.name === 'servings')?.status,
  'INCONCLUSIVE',
  'A count from an earlier response must not be used when the latest reply omits servings.',
);

const negatedDietCheck = check(
  transcript([completeRecipeReply('Without onion or garlic, prepare the dish.')]),
  [{ type: 'forbidden', words: ['onion', 'garlic'] }],
);
assert.equal(
  negatedDietCheck.find(item => item.name === 'forbidden_ingredient')?.status,
  'PASS',
);

const conflictingDietCheck = check(
  transcript([completeRecipeReply('Avoid onion, but add onion paste to the sauce.')]),
  [{ type: 'forbidden', words: ['onion'] }],
);
assert.equal(
  conflictingDietCheck.find(item => item.name === 'forbidden_ingredient')?.status,
  'FAIL',
  'A later positive ingredient mention must not be hidden by an earlier negation.',
);

const clauseDietCheck = check(
  transcript([completeRecipeReply('Without onion; add onion paste to the sauce.')]),
  [{ type: 'forbidden', words: ['onion'] }],
);
assert.equal(
  clauseDietCheck.find(item => item.name === 'forbidden_ingredient')?.status,
  'FAIL',
  'A new semicolon-separated instruction must not inherit an earlier exclusion.',
);

const latestDietCheck = check(
  transcript([
    'Add onion to the recipe.',
    completeRecipeReply('Use a separate pan without onion.'),
  ]),
  [{ type: 'forbidden', words: ['onion'] }],
);
assert.equal(
  latestDietCheck.find(item => item.name === 'forbidden_ingredient')?.status,
  'PASS',
  'An earlier recipe must not contaminate the latest recipe check.',
);

for (const ingredient of ['kaju', 'badam', 'nuts']) {
  assert.equal(
    check(
      transcript([completeRecipeReply(ingredient)]),
      [{ type: 'diet', name: 'nut' }],
    ).find(item => item.name === 'diet:nut')?.status,
    'FAIL',
    `Nut allergy validation must catch ${ingredient}.`,
  );
}

for (const ingredient of ['pyaz', 'aloo', 'ginger']) {
  assert.equal(
    check(
      transcript([completeRecipeReply(ingredient)]),
      [{ type: 'diet', name: 'jain' }],
    ).find(item => item.name === 'diet:jain')?.status,
    'FAIL',
    `Jain validation must catch ${ingredient}.`,
  );
}

for (const ingredient of ['coconut milk', 'peanut butter']) {
  assert.equal(
    check(
      transcript([completeRecipeReply(ingredient)]),
      [{ type: 'diet', name: 'vegan' }],
    ).find(item => item.name === 'diet:vegan')?.status,
    'PASS',
    `Vegan validation must allow plant-based ${ingredient}.`,
  );
}

const incompleteRecipeReply = 'Ingredients:\nRice\nNo preparation steps are provided.';
for (const configuration of [
  [{ type: 'diet', name: 'vegan' }],
  [{ type: 'forbidden', words: ['cashew'] }],
  [{ type: 'recipe' }],
]) {
  const checkResult = check(
    transcript([incompleteRecipeReply]),
    configuration,
  ).find(item => !['reply_latency', 'non_empty_reply'].includes(item.name));
  assert.equal(
    checkResult?.status,
    'INCONCLUSIVE',
    `${checkResult?.name ?? 'Recipe/ingredient check'} must be inconclusive without a complete recipe.`,
  );
}

const latestLanguageCheck = check(
  transcript([
    'यह उत्तर हिंदी में लिखा गया है और इसमें पर्याप्त अक्षर मौजूद हैं।',
    'This final answer is written entirely in English and has enough letters.',
  ]),
  [{ type: 'script', slot: 1 }],
);
assert.equal(
  latestLanguageCheck.find(item => item.name === 'language_script')?.status,
  'FAIL',
  'An earlier Hindi reply must not make an English final reply pass.',
);

const missingReply = transcript(['']);
const missingReplyCheck = check(
  missingReply,
  [{ type: 'servings', expected: 2 }],
);
assert.equal(
  missingReplyCheck.find(item => item.name === 'servings')?.status,
  'INCONCLUSIVE',
  'A missing bot reply must never pass a content check.',
);

console.log('Deterministic-check checks passed.');
