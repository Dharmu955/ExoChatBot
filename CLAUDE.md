# CLAUDE.md: rules for Claude Code in this repo

## Goal
Test only the EXO Magic Box WhatsApp bot named in the assignment. Keep the suite small, use real checks, and report honest verdicts. Do not over-build.

## Hard rules (from the assignment)
- Use a spare WhatsApp number only. Never send real personal data. Never submit a recipe.
- Stay below the assignment's 300-message total cap. The project is configured with a stricter 270-message safety cap.
- Keep at least 5 seconds between sends. All sends must go through `pages/WhatsAppPage.ts`; do not add a direct-send bypass.
- Never commit API keys, `.env` files, `auth.json`, or `.wa-session/` (the logged-in WhatsApp session).
- Use only the named EXO bot. No load testing.
- If live execution is scheduled, run it no more than once per day and keep it separate from ordinary static CI checks.

## How we write tests
- Exact properties are deterministic code checks in `tests/checks.ts`. Qualitative properties are evaluated against `docs/judge_rubric.md` by the local Ollama judge in `scripts/judge.ts` and `utils/ollamaJudge.ts` after Playwright transcripts are saved.
- A check that cannot decide returns INCONCLUSIVE, never PASS.
- Failure messages must say what broke: turn, message sent, value found, and value expected where applicable.
- Do not add arbitrary fixed sleeps to test logic. Use DOM/event-based waits. The only intentional pacing delay is the minimum 5-second gap between sends in `pages/WhatsAppPage.ts`.
- Each case owns its test data and transcript. Preserve the complete conversation in JSON.
- Every new deterministic check should have a test that demonstrates it can fail when the check is broken.

## Review checklist before accepting code
1. Can the assertion fail? Break the code on purpose and confirm.
2. Does a missing reply, missing number, or missing quote ever become PASS?
3. Are selectors or menu labels guessed? Mark them UNVERIFIED until checked in the real UI.
4. If an LLM judge is added, does it quote evidence verbatim, and is every quote verified against the transcript in code?
5. Is the message cost of every new case included in the budget? Keep the total below the configured 270-message cap.
6. Does the change preserve the 5-second send gap and single-worker execution?

## Where Claude got it wrong
Log every real mistake in `prompt_log.md` (what I asked, what Claude did, how I caught it, and what I changed).

## Current limitations
- WhatsApp selectors and language-menu labels remain unverified until checked against the live bot.
- The optional Ollama judge is implemented. It needs a locally installed model but no API key. Do not call it Claude; manually review judge reports and treat invalid evidence as INCONCLUSIVE.
- CI performs static TypeScript checks and test discovery only. It does not message the live WhatsApp bot.
