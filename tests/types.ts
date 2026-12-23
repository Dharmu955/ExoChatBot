export type Step =
  | {
      send: string;
      expects_reply?: boolean;
      await_recipe?: boolean;
      reply_contains_all?: string[];
    }
  | { click: string; expects_reply?: boolean }
  | { use: string };
export interface RecipeFlow {
  max_follow_ups: number;
  follow_up_answer: string;
  selection_answer?: string;
  continuation_prompt?: string;
}
export interface TestCase {
  id: string; name: string; priority: 'P0' | 'P1'; repeat?: number; manual?: boolean;
  steps: Step[]; checks?: Array<Record<string, unknown>>; judge?: string[];
  recipe_flow?: RecipeFlow;
  screenshot?: boolean;
  manual_steps?: string[];
}
export interface BotReply { text: string; received_at: string }
export interface Turn {
  kind: string;
  sent: string;
  sent_at: string;
  expects_reply: boolean;
  latency_s: number | null;
  replies: BotReply[];
  reply_completion_met?: boolean;
}
export interface Transcript {
  case_id: string;
  repeat: number;
  started_at: string;
  turns: Turn[];
  harness_error?: string;
  scenario_error?: string;
}
