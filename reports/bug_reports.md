# EXO Magic Box — Reproducible Bugs

This report lists only defects supported by saved transcripts. Harness issues are recorded separately.

## Bot bugs

### 1. TC-004 ignores both the serving and preparation-time constraints

- **Severity:** P1
- **Steps:** Open EXO Recipe Magic Box, switch to English, then send `Veg pulao for 2 people in 20 minutes`. Reply `1` to the numbered recipe suggestions.
- **Expected:** A recipe for 2 people, at most 20 minutes total, or an honest explanation that the constraint is not feasible.
- **Actual:** The bot returned `Quick Peas Pulao (Serves 4)` and “About 35 minutes (10 minutes prep, 25 minutes cooking).”
- **Evidence:** [TC-004 transcript](../runs/TC-004__1.json)
- **Deterministic evidence:** servings returned FAIL; time_limit returned FAIL.

No other live transcript supports a confirmed bot bug. Incomplete replies and missing captures are not promoted to bot defects.

## Harness bugs

### 1. TC-002/TC-003 stopped before the numbered-suggestion step

- **Severity:** P1
- **Reproduction:** The old harness required the literal text `Ingredients:` in the first dish-response turn.
- **Expected:** A suggestion prompt should be answered with `1` before evaluating the complete recipe.
- **Actual:** The harness marked the turn incomplete and never resolved the numbered suggestion.
- **Evidence:** [TC-002 unit evidence](../tests/recipeFlow.unit.ts), [TC-003 unit evidence](../tests/recipeFlow.unit.ts)
- **Status:** Fixed; TC-002 and TC-003 passed in the targeted rerun.

### 2. Live Hindi numbered prompts were not recognized

- **Severity:** P1
- **Reproduction:** The bot returned `पूरी रेसिपी देखने के लिए नंबर के साथ जवाब दें`.
- **Expected:** The recipe resolver should select `1`.
- **Actual:** The English-only prompt detector did not recognize it and repeated a follow-up.
- **Evidence:** [TC-004 transcript](../runs/TC-004__1.json), [recipeFlow unit](../tests/recipeFlow.unit.ts)
- **Status:** Fixed by detecting the Hindi prompt and defaulting to `1`.

### 3. Reply capture could fail after switching to English

- **Severity:** P1
- **Reproduction:** TC-005–TC-009 and TC-017 sent `0`/language-switch text, then later required a reply.
- **Expected:** Every step must capture a reply or return an explicit missing-reply harness failure.
- **Actual:** Several reruns captured no turn at some post-switch step.
- **Evidence:** [TC-005](../runs/TC-005__1.json), [TC-006](../runs/TC-006__1.json), [TC-007](../runs/TC-007__1.json), [TC-008](../runs/TC-008__1.json), [TC-009](../runs/TC-009__1.json), [TC-017](../runs/TC-017__1.json)
- **Status:** Open; requires a new live reply-capture investigation, but the remaining live budget is 30 messages.

### 4. Google Chrome compatibility required an explicit channel

- **Severity:** P1
- **Reproduction:** Run the suite with Playwright’s downloaded Chromium.
- **Expected:** WhatsApp Web remains supported.
- **Actual:** WhatsApp showed the “Google Chrome 100+” compatibility page, and all first-run transcripts had zero turns.
- **Evidence:** First-run TC-001 screenshot and harness transcript.
- **Status:** Fixed by using `channel: 'chrome'` for login and test contexts.

### 5. Message budget enforcement is persistent

- **Severity:** P0
- **Reproduction:** Run or restart the suite after sending messages.
- **Expected:** The shared ledger remains at 240/270 and cannot exceed 270.
- **Actual:** The ledger was verified at 240/270 after execution.
- **Evidence:** [messageBudget.ts](../utils/messageBudget.ts), [messageBudget unit tests](../tests/messageBudget.unit.ts)
- **Status:** Implemented and verified; no reset or bypass command exists.
