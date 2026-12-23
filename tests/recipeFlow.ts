import type { RecipeFlow } from './types';

export function hasCompleteRecipe(text: string): boolean {
  const hasIngredients = /\bingredients?\s*:/i.test(text);
  const preparationHeading = /(?:^|\n)\s*(?:steps?|method|preparation|instructions?|directions?)\s*:\s*/i.exec(text);
  if (!hasIngredients || !preparationHeading) {
    return false;
  }

  const preparationStart = preparationHeading.index + preparationHeading[0].length;
  const preparationText = text.slice(preparationStart);
  const nextSection = /(?:^|\n)\s*(?:serving style|serving size|language and region|source|time to prepare|notes?)\s*:/i.exec(preparationText);
  const preparation = nextSection
    ? preparationText.slice(0, nextSection.index)
    : preparationText;
  const instructionLines = preparation
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !/^read more$/i.test(line));
  const numberedSteps = preparation.match(
    /(?:^|\n)\s*(?:step\s*)?\d{1,2}[.)]\s+/gim,
  ) ?? [];
  const instructionCount = numberedSteps.length > 1
    ? numberedSteps.length
    : instructionLines.length > 1
      ? instructionLines.length
      : (preparation
          .replace(/^\s*(?:step\s*)?\d{1,2}[.)]\s+/i, '')
          .match(/[.!?](?:\s|$)/g) ?? []).length;

  return instructionCount >= 2;
}

export function hasRecipeSelectionPrompt(text: string): boolean {
  return /\b(?:reply|respond)\s+with\s+(?:a\s+)?(?:number|option)\b|\b(?:choose|select)\s+(?:a\s+)?(?:number|option)\b|पूरी रेसिपी देखने के लिए नंबर|नंबर के साथ जवाब दें/i.test(text);
}

export function selectRecipeFollowUp(
  text: string,
  flow: RecipeFlow,
  sentFollowUps: ReadonlySet<string>,
): string | null {
  const answer = hasRecipeSelectionPrompt(text)
    ? flow.selection_answer ?? '1'
    : flow.follow_up_answer;
  return answer && !sentFollowUps.has(answer) ? answer : null;
}
