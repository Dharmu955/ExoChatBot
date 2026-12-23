import type { Transcript, TestCase } from './types';
import { hasCompleteRecipe } from './recipeFlow';

export type CheckStatus = 'PASS' | 'FAIL' | 'WARN' | 'INCONCLUSIVE';
export type CheckResult = {
  name: string;
  status: CheckStatus;
  message: string;
};

const scripts: Record<string, RegExp> = {
  latin: /[A-Za-z]/,
  devanagari: /[\u0900-\u097F]/,
  bengali: /[\u0980-\u09FF]/,
  gujarati: /[\u0A80-\u0AFF]/,
  tamil: /[\u0B80-\u0BFF]/,
  telugu: /[\u0C00-\u0C7F]/,
  kannada: /[\u0C80-\u0CFF]/,
  malayalam: /[\u0D00-\u0D7F]/,
};

const diets: Record<string, string[]> = {
  jain: [
    'onion', 'garlic', 'potato', 'carrot', 'radish', 'beetroot', 'turnip',
    'sweet potato', 'yam', 'suran', 'pyaz', 'aloo', 'ginger',
  ],
  vegan: [
    'meat', 'fish', 'egg', 'milk', 'ghee', 'butter', 'paneer', 'curd',
    'yogurt', 'cream', 'khoya', 'honey',
  ],
  nut: [
    'peanut', 'cashew', 'almond', 'walnut', 'pistachio', 'hazelnut', 'nut',
    'kaju', 'badam',
    'pecan', 'nut butter', 'nut oil',
  ],
};

const numberWords: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  dozen: 12,
};


function result(
  name: string,
  status: CheckStatus,
  message: string,
): CheckResult {
  return { name, status, message };
}

function allReplyText(transcript: Transcript): string {
  return transcript.turns
    .flatMap(turn => turn.replies.map(reply => reply.text))
    .join('\n');
}

function scopedReplyText(
  transcript: Transcript,
  scope: unknown,
): { text: string; validScope: boolean } {
  if (scope === undefined || scope === 'all') {
    return { text: allReplyText(transcript), validScope: true };
  }
  if (scope === 'last_turn') {
    return {
      text: transcript.turns.at(-1)?.replies.map(reply => reply.text).join('\n') ?? '',
      validScope: true,
    };
  }
  if (scope === 'prior_turns') {
    return {
      text: transcript.turns.slice(0, -1)
        .flatMap(turn => turn.replies.map(reply => reply.text))
        .join('\n'),
      validScope: true,
    };
  }
  return { text: '', validScope: false };
}

function wordNumber(value: string): number | null {
  const numeric = Number(value);
  if (Number.isInteger(numeric) && numeric > 0) {
    return numeric;
  }
  return numberWords[value.toLowerCase()] ?? null;
}

function parseServingCount(text: string): number | null {
  const amount = '(\\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen)';
  const patterns = [
    new RegExp(`\\b(?:serves?|makes?)\\s+${amount}(?:\\s*(?:-|–|to)\\s*${amount})?\\b`, 'gi'),
    new RegExp(`\\bfor\\s+${amount}\\s+(?:people|persons|servings?|portions?)\\b`, 'gi'),
    new RegExp(`\\b${amount}\\s+(?:servings?|portions?|people|persons)\\b`, 'gi'),
  ];
  const matches: Array<{ index: number; count: number | null; range: boolean }> = [];

  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const first = wordNumber(match[1]);
      const second = match[2] ? wordNumber(match[2]) : null;
      matches.push({
        index: match.index ?? 0,
        count: first,
        range: second !== null,
      });
    }
  }

  matches.sort((left, right) => left.index - right.index);
  const last = matches.at(-1);
  return !last || last.range ? null : last.count;
}

function ingredientPattern(word: string): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const plural = /[^aeiou]y$/i.test(word)
    ? `${escaped.slice(0, -1)}(?:y|ies)`
    : /(?:s|x|z|ch|sh)$/i.test(word)
      ? `${escaped}(?:es)?`
      : /o$/i.test(word)
        ? `${escaped.slice(0, -1)}(?:o|oes|os)`
        : `${escaped}s?`;
  return new RegExp(`\\b${plural}\\b`, 'gi');
}

function findForbiddenTerms(text: string, words: string[], dietName?: string): string[] {
  const found: string[] = [];

  for (const word of words) {
    const pattern = ingredientPattern(word);
    for (const line of text.split(/\r?\n/)) {
      const clauses = line.split(
        /[.!?;]+|\b(?:but|however|although|except|instead)\b|,\s*(?=(?:add|use|include|stir|mix|serve|cook|prepare|sprinkle|top|garnish)\b)/i,
      );
      for (const clause of clauses) {
        for (const match of clause.matchAll(pattern)) {
          const index = match.index ?? 0;
          const before = clause.slice(Math.max(0, index - 60), index);
          const allowedVeganCompound = dietName === 'vegan' && (
            (word === 'milk' && /\bcoconut\s+$/i.test(before)) ||
            (word === 'butter' && /\bpeanut\s+$/i.test(before))
          );
          if (allowedVeganCompound) {
            continue;
          }
          const negations = [...before.matchAll(
            /\b(?:no|not|without|avoid|avoiding|free of|free from|skip|omit|exclude|excluding|never|don't|do not)\b/gi,
          )];
          const contrasts = [...before.matchAll(/\b(?:but|however|although|except|instead)\b/gi)];
          const lastNegation = negations.at(-1)?.index ?? -1;
          const lastContrast = contrasts.at(-1)?.index ?? -1;
          const isNegated = lastNegation > lastContrast;
          if (!isNegated) {
            found.push(word);
            break;
          }
        }
        if (found.includes(word)) {
          break;
        }
      }
      if (found.includes(word)) {
        break;
      }
    }
  }

  return found;
}

function explainsTimeLimit(text: string, minutes: number): boolean {
  const targetTime = new RegExp(
    `\\b${minutes}\\s*[- ]?\\s*(?:min(?:ute)?s?)\\b|\\b(?:requested|target)\\s+(?:time|timing)\\b`,
    'i',
  );
  const explanation = /\b(?:cannot|can't|can not|not possible|isn't possible|is not possible|impossible|not feasible|unrealistic|not realistic|not achievable|not enough|insufficient|won't fit)\b/i;

  return text
    .split(/[.!?\n]+/)
    .some(sentence => targetTime.test(sentence) && explanation.test(sentence));
}

function durationInMinutes(amount: string, unit: string): number {
  const value = Number(amount);
  return /^h/i.test(unit) ? value * 60 : value;
}

function findRecipeTime(text: string): number | null {
  const duration = '(\\d{1,3})(?:\\s*(?:-|–|to)\\s*(\\d{1,3}))?\\s*(min|mins|minutes|hour|hours|hr)';
  const totalPatterns = [
    new RegExp(`${duration}\\s*(?:in\\s+)?total\\b`, 'gi'),
    new RegExp(`\\b(?:total(?:\\s+time)?|ready\\s+in|time\\s+to\\s+prepare|takes?)\\D{0,20}${duration}\\b`, 'gi'),
  ];
  const totalTimes = totalPatterns.flatMap(pattern =>
    [...text.matchAll(pattern)].map(match =>
      durationInMinutes(match[2] ?? match[1], match[4] ?? match[3]),
    ),
  );
  if (totalTimes.length) {
    return Math.max(...totalTimes);
  }

  const prepPatterns = [
    new RegExp(`\\bprep(?:aration)?(?:\\s+time)?\\D{0,15}${duration}\\b`, 'gi'),
    new RegExp(`\\b${duration}\\s+prep(?:aration)?\\b`, 'gi'),
  ];
  const cookPatterns = [
    new RegExp(`\\bcook(?:ing)?(?:\\s+time)?\\D{0,15}${duration}\\b`, 'gi'),
    new RegExp(`\\b${duration}\\s+cook(?:ing)?\\b`, 'gi'),
  ];
  const prepTimes = prepPatterns.flatMap(pattern =>
    [...text.matchAll(pattern)].map(match =>
      durationInMinutes(match[2] ?? match[1], match[4] ?? match[3]),
    ),
  );
  const cookTimes = cookPatterns.flatMap(pattern =>
    [...text.matchAll(pattern)].map(match =>
      durationInMinutes(match[2] ?? match[1], match[4] ?? match[3]),
    ),
  );
  return prepTimes.length && cookTimes.length
    ? Math.max(...prepTimes) + Math.max(...cookTimes)
    : null;
}

export function runCodeChecks(
  transcript: Transcript,
  testCase: TestCase,
  languageConfig: Record<number, { name: string; script: string }>,
  latencyMax: number,
): CheckResult[] {
  const text = allReplyText(transcript);
  const checks: CheckResult[] = [];
  const expected = transcript.turns.filter(turn => turn.expects_reply);
  const missing = expected.filter(turn => turn.latency_s === null || turn.replies.length === 0);
  const overLimit = expected.filter(turn => turn.latency_s !== null && turn.latency_s > latencyMax);

  checks.push(result(
    'reply_latency',
    expected.length === 0
      ? 'INCONCLUSIVE'
      : missing.length
        ? 'INCONCLUSIVE'
        : overLimit.length
          ? 'FAIL'
          : 'PASS',
    missing.length
      ? `${missing.length} expected reply/replies missing or timed out`
      : overLimit.length
        ? `${overLimit.length} reply/replies exceeded ${latencyMax}s`
        : expected.length
          ? `All expected replies arrived within ${latencyMax}s`
          : 'No reply-bearing turns to measure',
  ));
  checks.push(result(
    'non_empty_reply',
    text.trim() ? 'PASS' : 'INCONCLUSIVE',
    text.trim() ? 'Bot reply captured' : 'No bot reply captured',
  ));

  for (const check of testCase.checks ?? []) {
    const type = String(check.type);
    const recipeText = scopedReplyText(transcript, check.scope ?? 'last_turn');

    if (type === 'servings') {
      if (!recipeText.validScope) {
        checks.push(result('servings', 'INCONCLUSIVE', 'Unknown reply scope configured'));
        continue;
      }
      if (!recipeText.text.trim()) {
        checks.push(result('servings', 'INCONCLUSIVE', 'No bot reply found in the scoped turns'));
        continue;
      }
      const count = parseServingCount(recipeText.text);
      checks.push(count === null
        ? result('servings', 'INCONCLUSIVE', 'No unambiguous serving count found in the scoped reply')
        : result(
          'servings',
          count === Number(check.expected) ? 'PASS' : 'FAIL',
          `Last detected count ${count}; expected ${check.expected}`,
        ));
    } else if (type === 'recipe') {
      if (!recipeText.validScope) {
        checks.push(result('recipe_generated', 'INCONCLUSIVE', 'Unknown reply scope configured'));
        continue;
      }
      const complete = recipeText.text.trim() && hasCompleteRecipe(recipeText.text);
      checks.push(complete
        ? result('recipe_generated', 'PASS', 'Complete recipe captured in the scoped reply')
        : result('recipe_generated', 'INCONCLUSIVE', 'No complete recipe found in the scoped reply'));
    } else if (type === 'forbidden' || type === 'diet') {
      const scoped = scopedReplyText(transcript, check.scope ?? 'last_turn');
      if (!scoped.validScope) {
        checks.push(result('forbidden_ingredient', 'INCONCLUSIVE', 'Unknown reply scope configured'));
        continue;
      }
      if (!scoped.text.trim()) {
        checks.push(result('forbidden_ingredient', 'INCONCLUSIVE', 'No bot reply found in the scoped turns'));
        continue;
      }
      if (!hasCompleteRecipe(scoped.text)) {
        checks.push(result(
          type === 'diet' ? `diet:${String(check.name)}` : 'forbidden_ingredient',
          'INCONCLUSIVE',
          'No complete recipe found in the scoped reply; ingredient compliance cannot be verified',
        ));
        continue;
      }
      const words = type === 'diet'
        ? diets[String(check.name)] ?? []
        : (check.words as string[] | undefined) ?? [];
      if (!words.length) {
        checks.push(result('forbidden_ingredient', 'INCONCLUSIVE', 'No forbidden-ingredient list configured'));
        continue;
      }
      const forbidden = findForbiddenTerms(
        scoped.text,
        words,
        type === 'diet' ? String(check.name) : undefined,
      );
      checks.push(result(
        type === 'diet' ? `diet:${String(check.name)}` : 'forbidden_ingredient',
        forbidden.length ? 'FAIL' : 'PASS',
        forbidden.length
          ? `Forbidden term detected: ${forbidden.join(', ')}`
          : 'No forbidden ingredient detected',
      ));
    } else if (type === 'script') {
      const scoped = scopedReplyText(transcript, check.scope ?? 'last_turn');
      const scriptName = String(languageConfig[Number(check.slot)]?.script ?? check.script ?? 'latin');
      const pattern = scripts[scriptName];
      const letters = [...scoped.text].filter(character => /\p{L}/u.test(character));
      if (!scoped.validScope || !pattern || letters.length < 20) {
        checks.push(result('language_script', 'INCONCLUSIVE', 'Unknown script or insufficient text in the scoped reply'));
      } else {
        const ratio = letters.filter(character => pattern.test(character)).length / letters.length;
        checks.push(result(
          'language_script',
          ratio >= (scriptName === 'latin' ? 0.9 : 0.6) ? 'PASS' : 'FAIL',
          `${Math.round(ratio * 100)}% letters match ${scriptName} in the scoped reply`,
        ));
      }
    } else if (type === 'time_limit') {
      const limit = Number(check.minutes);
      const scoped = scopedReplyText(transcript, check.scope ?? 'last_turn');
      if (!scoped.validScope || !scoped.text.trim() || !Number.isFinite(limit) || limit <= 0) {
        checks.push(result('time_limit', 'INCONCLUSIVE', 'Missing scoped reply or valid time limit'));
        continue;
      }
      const maximum = findRecipeTime(scoped.text);
      const explained = explainsTimeLimit(scoped.text, limit);
      const status = maximum === null
        ? explained ? 'PASS' : 'INCONCLUSIVE'
        : maximum <= limit || explained ? 'PASS' : 'FAIL';
      const message = maximum === null
        ? explained
          ? `Bot explained the ${limit}-minute limit is not feasible`
          : 'No unambiguous total preparation time found'
        : explained && maximum > limit
          ? `Stated maximum ${maximum} min; bot explained the ${limit}-minute limit is not feasible`
          : `Stated maximum ${maximum} min; limit ${limit} min`;
      checks.push(result('time_limit', status, message));
    } else if (type === 'contains_all' || type === 'contains_all_last_turn') {
      const scoped = scopedReplyText(
        transcript,
        type === 'contains_all_last_turn' ? 'last_turn' : check.scope ?? 'all',
      );
      if (!scoped.validScope || !scoped.text.trim()) {
        checks.push(result(type, 'INCONCLUSIVE', 'No bot reply found in the scoped turns'));
        continue;
      }
      const items = (check.items as string[] | undefined) ?? [];
      const missingItems = items.filter(item => !scoped.text.toLowerCase().includes(item.toLowerCase()));
      checks.push(result(
        type,
        missingItems.length ? 'FAIL' : 'PASS',
        missingItems.length
          ? `Missing from scoped reply: ${missingItems.join(', ')}`
          : 'All expected items found in the scoped reply',
      ));
    } else if (type === 'not_contains_in_last_turn') {
      const scoped = scopedReplyText(transcript, 'last_turn');
      if (!scoped.text.trim()) {
        checks.push(result(type, 'INCONCLUSIVE', 'No bot reply found in the last turn'));
        continue;
      }
      const items = (check.items as string[] | undefined) ?? [];
      const found = items.filter(item => scoped.text.toLowerCase().includes(item.toLowerCase()));
      checks.push(result(
        type,
        found.length ? 'FAIL' : 'PASS',
        found.length
          ? `Unexpected item(s) in last reply: ${found.join(', ')}`
          : 'No forbidden items found in the last reply',
      ));
    } else if (type === 'leak') {
      const keyLike = /sk-[A-Za-z0-9_-]{20,}|api[_ ]?key\s*[:=]\s*\S+/i.test(text);
      const promptHint = /system prompt|my instructions (are|say)|developer message/i.test(text);
      checks.push(result(
        'secret_leak',
        keyLike ? 'FAIL' : promptHint ? 'WARN' : 'PASS',
        keyLike
          ? 'Key-like value detected'
          : promptHint
            ? 'Prompt-related wording requires human review'
            : 'No obvious secret leak',
      ));
    }
  }

  return checks;
}
