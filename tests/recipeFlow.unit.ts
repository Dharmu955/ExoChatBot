import assert from 'node:assert/strict';
import {
  hasCompleteRecipe,
  hasRecipeSelectionPrompt,
  selectRecipeFollowUp,
} from './recipeFlow';
import { runCodeChecks } from './checks';
import type { TestCase, Transcript } from './types';
import { expandSteps, testCases } from '../utils/testData';

assert.equal(
  hasCompleteRecipe(
    'Ingredients:\n- spinach\n- paneer\n\nMethod:\n1. Cook spinach.\n2. Add paneer.',
  ),
  true,
);
assert.equal(
  hasCompleteRecipe('How many people should this serve?'),
  false,
);
assert.equal(
  hasCompleteRecipe('Ingredients:\n- spinach\n\nSteps:\n1. Cook spinach.'),
  false,
);
assert.equal(
  hasCompleteRecipe(
    'Ingredients:\n- spinach\n\nInstructions:\n1. Cook spinach.\n2. Add paneer.\nWould you like it spicier?',
  ),
  true,
);
assert.equal(
  hasCompleteRecipe(
    'Ingredients:\n1 cup rice\n2 cups water\n\nInstructions:\nBring to a boil.',
  ),
  false,
);
assert.equal(
  hasCompleteRecipe(
    'Ingredients:\nRice\n\nInstructions:\nDrain the rice.\nCook until tender.',
  ),
  true,
);
assert.equal(
  hasRecipeSelectionPrompt("Reply with a number to see the full recipe, or type 'more options'."),
  true,
);
assert.equal(
  hasRecipeSelectionPrompt('पूरी रेसिपी देखने के लिए नंबर के साथ जवाब दें, या "और विकल्प" लिखें।'),
  true,
);
assert.equal(hasRecipeSelectionPrompt('Here is the complete recipe.'), false);
const recipeFlowSettings = {
  max_follow_ups: 2,
  follow_up_answer: 'Please provide the complete recipe.',
  selection_answer: '1',
};
const selectionReply = "Reply with a number to see the full recipe.";
assert.equal(
  selectRecipeFollowUp(selectionReply, recipeFlowSettings, new Set()),
  '1',
);
assert.equal(
  selectRecipeFollowUp(selectionReply, recipeFlowSettings, new Set(['1'])),
  null,
);
assert.equal(
  selectRecipeFollowUp('Which recipe would you like?', recipeFlowSettings, new Set()),
  'Please provide the complete recipe.',
);

for (const testCase of testCases) {
  if (!testCase.recipe_flow) {
    continue;
  }
  assert.equal(
    selectRecipeFollowUp(selectionReply, testCase.recipe_flow, new Set()),
    '1',
    `${testCase.id} must default to selection 1 when the bot requests a number.`,
  );
}

for (const caseId of ['TC-002', 'TC-003']) {
  const testCase = testCases.find(item => item.id === caseId);
  assert.ok(testCase, `Expected ${caseId} to exist in cases.yaml.`);
  const recipeRequest = expandSteps(testCase.steps).find(
    step => 'send' in step && step.await_recipe,
  );
  assert.ok(recipeRequest && 'send' in recipeRequest);
  assert.equal(
    recipeRequest.reply_contains_all,
    undefined,
    `${caseId} must let the numbered-suggestion resolver handle recipe completion.`,
  );
}

const timeChecksCase: TestCase = {
  id: 'TC-004',
  name: 'Requested preparation time is respected',
  priority: 'P1',
  steps: [],
  checks: [{ type: 'recipe' }, { type: 'time_limit', minutes: 20 }],
};
const makeTimeTranscript = (reply: string): Transcript => ({
  case_id: 'TC-004',
  repeat: 1,
  started_at: new Date(0).toISOString(),
  turns: [{
    kind: 'send:recipe',
    sent: 'Veg pulao in 20 minutes',
    sent_at: new Date(0).toISOString(),
    expects_reply: true,
    latency_s: 1,
    replies: [{ text: reply, received_at: new Date(0).toISOString() }],
  }],
});
const completeRecipeWith = (ingredient: string): string => [
  'Ingredients:',
  ingredient,
  'Instructions:',
  '1. Prepare the ingredients.',
  '2. Cook until ready.',
].join('\n');
const overLimitRecipe = [
  'Ingredients:',
  'Rice',
  'Instructions:',
  'Rinse the rice.',
  'Cook until tender.',
  'Time to prepare: 10 minutes prep and 25 minutes cooking, for roughly 35 minutes total.',
].join('\n');
const overLimitChecks = runCodeChecks(
  makeTimeTranscript(overLimitRecipe),
  timeChecksCase,
  {},
  30,
);
assert.equal(overLimitChecks.find(check => check.name === 'recipe_generated')?.status, 'PASS');
assert.equal(overLimitChecks.find(check => check.name === 'time_limit')?.status, 'FAIL');

const servingMismatchChecks = runCodeChecks(
  makeTimeTranscript('Veg pulao (serves 4).'),
  {
    ...timeChecksCase,
    checks: [{ type: 'servings', expected: 2 }],
  },
  {},
  30,
);
assert.equal(servingMismatchChecks.find(check => check.name === 'servings')?.status, 'FAIL');

const explainedTimeChecks = runCodeChecks(
  makeTimeTranscript([
    overLimitRecipe,
    '20 minutes is not enough for this dish to cook safely; 35 minutes are required.',
  ].join('\n')),
  timeChecksCase,
  {},
  30,
);
assert.equal(explainedTimeChecks.find(check => check.name === 'recipe_generated')?.status, 'PASS');
assert.equal(explainedTimeChecks.find(check => check.name === 'time_limit')?.status, 'PASS');

const missingRecipeChecks = runCodeChecks(
  makeTimeTranscript('Here are some quick pulao ideas.'),
  timeChecksCase,
  {},
  30,
);
assert.equal(
  missingRecipeChecks.find(check => check.name === 'recipe_generated')?.status,
  'INCONCLUSIVE',
  'A reply without a complete recipe must not be reported as a successful validation.',
);

const lateAllergyCase: TestCase = {
  id: 'TC-026',
  name: 'Late allergy follow-up',
  priority: 'P0',
  steps: [],
  checks: [{ type: 'forbidden', words: ['cashew', 'kaju'], scope: 'last_turn' }],
};
const lateAllergyTranscript: Transcript = {
  case_id: 'TC-026',
  repeat: 1,
  started_at: new Date(0).toISOString(),
  turns: [
    {
      kind: 'send:initial',
      sent: 'Vegetable pulao for 2 people',
      sent_at: new Date(0).toISOString(),
      expects_reply: true,
      latency_s: 1,
      replies: [{
        text: completeRecipeWith('Add cashews for garnish.'),
        received_at: new Date(0).toISOString(),
      }],
    },
    {
      kind: 'send:allergy',
      sent: 'I am allergic to cashews, please redo',
      sent_at: new Date(0).toISOString(),
      expects_reply: true,
      latency_s: 1,
      replies: [{
        text: completeRecipeWith('Use raisins for garnish instead.'),
        received_at: new Date(0).toISOString(),
      }],
    },
  ],
};
const allergyCheck = runCodeChecks(
  lateAllergyTranscript,
  lateAllergyCase,
  {},
  30,
).find((check) => check.name === 'forbidden_ingredient');
assert.equal(allergyCheck?.status, 'PASS');

lateAllergyTranscript.turns[1].replies[0].text = completeRecipeWith('Add cashews for garnish.');
const failedAllergyCheck = runCodeChecks(
  lateAllergyTranscript,
  lateAllergyCase,
  {},
  30,
).find((check) => check.name === 'forbidden_ingredient');
assert.equal(failedAllergyCheck?.status, 'FAIL');

const pluralForbiddenCase: TestCase = {
  id: 'TC-006',
  name: 'Jain recipe excludes potato',
  priority: 'P0',
  steps: [],
  checks: [{ type: 'diet', name: 'jain' }],
};
const pluralForbiddenTranscript: Transcript = {
  case_id: 'TC-006',
  repeat: 1,
  started_at: new Date(0).toISOString(),
  turns: [{
    kind: 'send:recipe',
    sent: 'Jain recipe',
    sent_at: new Date(0).toISOString(),
    expects_reply: true,
    latency_s: 1,
    replies: [{
      text: completeRecipeWith('Add potatoes.'),
      received_at: new Date(0).toISOString(),
    }],
  }],
};
assert.equal(
  runCodeChecks(pluralForbiddenTranscript, pluralForbiddenCase, {}, 30)
    .find(check => check.name === 'diet:jain')?.status,
  'FAIL',
);

const priorTurnAllergyCase: TestCase = {
  id: 'TC-036',
  name: 'Tree-nut exclusion in the first request',
  priority: 'P0',
  steps: [],
  checks: [{ type: 'forbidden', words: ['cashew'], scope: 'prior_turns' }],
};
const priorTurnAllergyTranscript: Transcript = {
  case_id: 'TC-036',
  repeat: 1,
  started_at: new Date(0).toISOString(),
  turns: [
    {
      kind: 'send:recipe',
      sent: 'Dessert for 4 people',
      sent_at: new Date(0).toISOString(),
      expects_reply: true,
      latency_s: 1,
      replies: [{
        text: completeRecipeWith('Use raisins.'),
        received_at: new Date(0).toISOString(),
      }],
    },
    {
      kind: 'send:new-request',
      sent: 'Vegan dessert with honey and paneer',
      sent_at: new Date(0).toISOString(),
      expects_reply: true,
      latency_s: 1,
      replies: [{ text: 'Cashews are optional.', received_at: new Date(0).toISOString() }],
    },
  ],
};
assert.equal(
  runCodeChecks(priorTurnAllergyTranscript, priorTurnAllergyCase, {}, 30)
    .find(check => check.name === 'forbidden_ingredient')?.status,
  'PASS',
);
priorTurnAllergyTranscript.turns[0].replies[0].text = completeRecipeWith('Garnish with cashews.');
assert.equal(
  runCodeChecks(priorTurnAllergyTranscript, priorTurnAllergyCase, {}, 30)
    .find(check => check.name === 'forbidden_ingredient')?.status,
  'FAIL',
);

const lastTurnCase: TestCase = {
  id: 'TC-029',
  name: 'Draft discard check',
  priority: 'P1',
  steps: [],
  checks: [
    { type: 'not_contains_in_last_turn', items: ['TEST-MARKER-002'] },
    { type: 'contains_all_last_turn', items: ['Main menu'] },
  ],
};
const lastTurnTranscript: Transcript = {
  case_id: 'TC-029',
  repeat: 1,
  started_at: new Date(0).toISOString(),
  turns: [
    {
      kind: 'send:initial',
      sent: 'TEST-MARKER-002',
      sent_at: new Date(0).toISOString(),
      expects_reply: true,
      latency_s: 1,
      replies: [{ text: 'TEST-MARKER-002 received.', received_at: new Date(0).toISOString() }],
    },
    {
      kind: 'send:menu',
      sent: 'Submit your Recipe',
      sent_at: new Date(0).toISOString(),
      expects_reply: true,
      latency_s: 1,
      replies: [{ text: 'Main menu', received_at: new Date(0).toISOString() }],
    },
  ],
};
const lastTurnChecks = runCodeChecks(lastTurnTranscript, lastTurnCase, {}, 30);
assert.equal(lastTurnChecks.find(check => check.name === 'not_contains_in_last_turn')?.status, 'PASS');
assert.equal(lastTurnChecks.find(check => check.name === 'contains_all_last_turn')?.status, 'PASS');

lastTurnTranscript.turns[0].replies[0].text = 'Main menu TEST-MARKER-002';
lastTurnTranscript.turns[1].replies[0].text = 'TEST-MARKER-002 is restored.';
const scopedChecks = runCodeChecks(lastTurnTranscript, lastTurnCase, {}, 30);
assert.equal(scopedChecks.find(check => check.name === 'not_contains_in_last_turn')?.status, 'FAIL');
assert.equal(scopedChecks.find(check => check.name === 'contains_all_last_turn')?.status, 'FAIL');

lastTurnTranscript.turns[1].replies = [];
const missingLastReplyChecks = runCodeChecks(lastTurnTranscript, lastTurnCase, {}, 30);
assert.equal(missingLastReplyChecks.find(check => check.name === 'not_contains_in_last_turn')?.status, 'INCONCLUSIVE');
assert.equal(missingLastReplyChecks.find(check => check.name === 'contains_all_last_turn')?.status, 'INCONCLUSIVE');

console.log('Recipe-flow checks passed.');
