import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../fixtures/testFixtures';
import { testCases, botConfig, expandSteps } from '../utils/testData';
import type { WhatsAppPage } from '../pages/WhatsAppPage';
import type { TestCase, Transcript } from './types';
import { runCodeChecks } from './checks';
import {
  hasCompleteRecipe,
  hasRecipeSelectionPrompt,
  selectRecipeFollowUp,
} from './recipeFlow';

async function sendAndRecord(
  whatsapp: WhatsAppPage,
  transcript: Transcript,
  message: string,
): Promise<void> {
  const turn = await whatsapp.sendMessage(message);
  transcript.turns.push(turn);
  if (turn.replies.length === 0) {
    throw new Error(
      `BOT_REPLY_NOT_CAPTURED: ${transcript.case_id} expected a reply after "${turn.sent}" before continuing.`,
    );
  }
}

async function resolveRecipeFlow(
  whatsapp: WhatsAppPage,
  transcript: Transcript,
  testCase: TestCase,
): Promise<boolean> {
  const flow = testCase.recipe_flow;
  if (!flow) {
    throw new Error(
      `${testCase.id}: await_recipe requires recipe_flow configuration.`,
    );
  }

  let recipeText =
    transcript.turns.at(-1)?.replies.map((reply) => reply.text).join('\n') ??
    '';
  let followUps = 0;
  const sentFollowUps = new Set<string>();

  while (!hasCompleteRecipe(recipeText) && followUps < flow.max_follow_ups) {
    const needsSelection = hasRecipeSelectionPrompt(recipeText);
    const answer = selectRecipeFollowUp(recipeText, flow, sentFollowUps);
    if (!answer) {
      transcript.scenario_error =
        needsSelection && !flow.selection_answer
          ? `${testCase.id}: bot requested a recipe selection, but no selection_answer is configured.`
          : `${testCase.id}: stopping instead of repeating follow-up "${needsSelection ? flow.selection_answer : flow.follow_up_answer}".`;
      return false;
    }

    await sendAndRecord(whatsapp, transcript, answer);
    sentFollowUps.add(answer);
    recipeText =
      transcript.turns.at(-1)?.replies.map((reply) => reply.text).join('\n') ??
      '';
    followUps++;
  }

  if (!hasCompleteRecipe(recipeText)) {
    transcript.scenario_error =
      `${testCase.id}: no complete recipe detected after ${followUps} follow-up attempt(s).`;
    return false;
  }

  if (flow.continuation_prompt) {
    await sendAndRecord(whatsapp, transcript, flow.continuation_prompt);
  }

  return true;
}

async function runCase(
  whatsapp: WhatsAppPage,
  testCase: TestCase,
  repeat: number,
): Promise<Transcript> {
  const transcript: Transcript = {
    case_id: testCase.id,
    repeat,
    started_at: new Date().toISOString(),
    turns: [],
  };

  try {
    await whatsapp.openChat(botConfig.contact_name, botConfig.url);

    for (const step of expandSteps(testCase.steps)) {
      const turn = 'send' in step
        ? await whatsapp.sendMessage(
            step.send,
            step.expects_reply ?? true,
            step.reply_contains_all,
          )
        : await whatsapp.clickReply(step.click, step.expects_reply ?? true);

      transcript.turns.push(turn);
      if (
        'send' in step &&
        step.reply_contains_all?.length &&
        !turn.reply_completion_met
      ) {
        const replyText = turn.replies.map(reply => reply.text).join('\n').toLowerCase();
        const missing = step.reply_contains_all.filter(
          phrase => !replyText.includes(phrase.toLowerCase()),
        );
        throw new Error(
          `BOT_REPLY_INCOMPLETE: ${testCase.id} did not receive the full reply after "${turn.sent}". Missing: ${missing.join(', ') || 'expected completion marker'}.`,
        );
      }

      if ((step.expects_reply ?? true) && turn.replies.length === 0) {
        throw new Error(
          `BOT_REPLY_NOT_CAPTURED: ${testCase.id} expected a reply after "${turn.sent}" before continuing.`,
        );
      }

      if ('send' in step && step.await_recipe) {
        const recipeReady = await resolveRecipeFlow(
          whatsapp,
          transcript,
          testCase,
        );
        if (!recipeReady) {
          return transcript;
        }
      }
    }
  } catch (error) {
    transcript.harness_error = error instanceof Error ? error.message : String(error);
  }

  return transcript;
}

async function saveTranscript(
  testCase: TestCase,
  transcript: Transcript,
  whatsapp: WhatsAppPage,
): Promise<void> {
  fs.mkdirSync('runs', { recursive: true });

  const repeat = transcript.repeat;
  const transcriptPath = path.join('runs', `${testCase.id}__${repeat}.json`);
  fs.writeFileSync(transcriptPath, JSON.stringify(transcript, null, 2));

  await test.info().attach(`${testCase.id}-run-${repeat}-transcript`, {
    path: transcriptPath,
    contentType: 'application/json',
  });

  if (testCase.screenshot) {
    const screenshotPath = path.join('runs', `${testCase.id}__${repeat}.png`);
    fs.writeFileSync(screenshotPath, await whatsapp.screenshot());
    await test.info().attach(`${testCase.id}-run-${repeat}-screenshot`, {
      path: screenshotPath,
      contentType: 'image/png',
    });
  }
}

function assertChecks(testCase: TestCase, transcript: Transcript): void {
  const checks = runCodeChecks(
    transcript,
    testCase,
    botConfig.languages,
    botConfig.latency_max_s,
  );

  fs.writeFileSync(
    path.join('runs', `${testCase.id}__${transcript.repeat}.checks.json`),
    JSON.stringify(checks, null, 2),
  );

  expect(
    transcript.harness_error,
    `${testCase.id}: WhatsApp interaction failed`,
  ).toBeUndefined();

  expect(
    transcript.scenario_error,
    `${testCase.id}: scenario requirement was not met`,
  ).toBeUndefined();

  for (const check of checks) {
    if (check.status === 'WARN') {
      test.info().annotations.push({
        type: 'warning',
        description: `${testCase.id} ${check.name}: ${check.message}`,
      });
      continue;
    }
    expect.soft(
      check.status,
      `${testCase.id} ${check.name}: ${check.message}`,
    ).toBe('PASS');
  }
}

export function getTestCase(caseId: string): TestCase {
  const testCase = testCases.find((item) => item.id === caseId);
  if (!testCase || testCase.manual) {
    throw new Error(`Unknown or manual test case: ${caseId}`);
  }

  return testCase;
}

export async function runTestCase(
  testCase: TestCase,
  whatsapp: WhatsAppPage,
): Promise<void> {
  if (testCase.recipe_flow) {
    const possibleReplyTurns =
      expandSteps(testCase.steps).length +
      testCase.recipe_flow.max_follow_ups +
      Number(Boolean(testCase.recipe_flow.continuation_prompt));
    const captureBudgetMs =
      possibleReplyTurns *
      (botConfig.reply_timeout_s + botConfig.min_gap_s) *
      1000;
    test.setTimeout(Math.max(6 * 60 * 1000, captureBudgetMs + 30_000));
  }

  const repeat = test.info().repeatEachIndex + 1;
  const transcript = await runCase(whatsapp, testCase, repeat);
  await saveTranscript(testCase, transcript, whatsapp);
  assertChecks(testCase, transcript);
}
