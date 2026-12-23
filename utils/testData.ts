import fs from 'node:fs';
import YAML from 'yaml';
import type { Step, TestCase } from '../tests/types';

export type BotConfig = {
  contact_name: string;
  url: string;
  message_cap: number;
  min_gap_s: number;
  latency_max_s: number;
  reply_timeout_s: number;
  reply_quiet_s: number;
  top10: string[];
  languages: Record<number, { name: string; script: string }>;
};
type TestData = { config: BotConfig; macros: Record<string, Step[]>; cases: TestCase[] };
const data = YAML.parse(fs.readFileSync('test-data/cases.yaml', 'utf8')) as TestData;
export const botConfig = data.config;
export const testCases = data.cases;
export function expandSteps(steps: Step[], stack: string[] = []): Exclude<Step, { use: string }>[] {
  return steps.flatMap(step => {
    if ('use' in step) {
      if (stack.includes(step.use)) throw new Error(`Macro cycle: ${[...stack, step.use].join(' -> ')}`);
      const macro = data.macros[step.use];
      if (!macro) throw new Error(`Unknown macro: ${step.use}`);
      return expandSteps(macro, [...stack, step.use]);
    }
    return [step];
  });
}
