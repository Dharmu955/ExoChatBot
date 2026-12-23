# Prompt log and Claude's mistakes

The brief asks for **at least three** places where Claude got something wrong and how I caught it.
All entries below come from real sessions.

## Three to read first
- **Mistake 16:** the judge passed a 35-minute recipe for a 30-minute request.
- **Mistake 15:** a code check read 10 minutes from a recipe that said 35 minutes total.
- **Mistake 8:** "cashews" escaped the allergy check for "cashew".

## Format

### Mistake N: one-line title
- **Asked:** the prompt, short.
- **Claude did:** what it produced.
- **How I caught it:** the test, the manual check, or the transcript that showed it.
- **Fix / what I rejected:** what I changed and why.

## Mistake 1
- **Asked:** Run only the QR login.
- **Claude did:** Reported that login passed after the script saved storage state, but the script closed the browser immediately afterward.
- **How I caught it:** I said login was not happening; inspection showed `context.close()` ran as soon as the state was saved.
- **Fix / what I rejected:** Keep the browser open until it is closed by the user, and make login success distinct from simply starting the script.

## Mistake 2
- **Asked:** Keep the QR login browser open.
- **Claude did:** Added a wait for the browser to close, but left Playwright's default 30-second timeout enabled.
- **How I caught it:** The login process reported a timeout while waiting for the browser's close event.
- **Fix / what I rejected:** Disable the event timeout so the browser remains open until the user closes it.

## Mistake 3
- **Asked:** Run the single TC-001 case after refreshing the WhatsApp login.
- **Claude did:** Started the test before the login refresh had finished, so it loaded the older saved session and timed out before the chat search appeared.
- **How I caught it:** The failure context showed the search textbox timeout; file timestamps showed the refreshed login state was saved after the test started.
- **Fix / what I rejected:** Changed the worker fixture to open the existing `.wa-session` profile directly and restore only the per-tab session storage, so tests no longer depend on a separate `auth.json` snapshot.

## Mistake 4
- **Asked:** Explain the TC-001 failure.
- **Claude did:** Concluded the bot had not replied, although the transcript only showed that no reply was captured.
- **How I caught it:** I said the bot replied; the saved trace showed the menu in the chat pane and current `conv-msg-*` elements instead of the old `.message-in` selector.
- **Fix / what I rejected:** Updated reply capture to use the message markup confirmed in the trace; do not mark a missing captured reply as PASS.

## Mistake 5
- **Asked:** Check why TC-002 did not send the recipe request.
- **Claude did:** Used an incoming-message count as a baseline even though WhatsApp virtualizes the conversation list, and allowed the macro to continue after a missing reply.
- **How I caught it:** The transcript contained only `Hi` and the recipe-menu click, with no replies; the trace showed the test then waiting for `English` until the page closed.
- **Fix / what I rejected:** Wait for a new incoming message ID instead of a count and stop the case when an expected reply is missing.

## Mistake 6
- **Asked:** Implement the workbook's TC-002 follow-up and recipe-flow checks.
- **Claude did:** Initially nested a block mapping inside a compact YAML mapping, which made Playwright test discovery fail while parsing the case data.
- **How I caught it:** `npx playwright test --list` reported a YAML parse error at TC-002.
- **Fix / what I rejected:** Rewrote TC-002 as a normal block mapping and reran typecheck, unit checks, and discovery successfully.

## Mistake 7
- **Asked:** Check why the recipe name was not sent and why TC-002 took so long.
- **Claude did:** Set a 30-minute test timeout and left Playwright locator actions without a finite timeout, so a missing "English" option could block the flow.
- **How I caught it:** The saved trace showed the test waiting about 124 seconds on the "English" click; the recipe send step never ran.
- **Fix / what I rejected:** Set a 10-second default action timeout and a six-minute budget only for the bounded multi-turn recipe case; did not guess an unverified menu selector.

## Mistake 8
- **Asked:** Align the allergy and input-validation cases with the edited workbook.
- **Claude did:** Left the forbidden-ingredient check matching only singular whole words, so a reply containing "cashews" could escape a check for "cashew".
- **How I caught it:** The focused unit test expected an allergy violation to fail but received PASS.
- **Fix / what I rejected:** Added plural-aware matching and a regression test; scoped TC-036's tree-nut scan to the first request so the later vegan-conflict response cannot create an unrelated failure.

## Mistake 9
- **Asked:** Make TC-002 wait for the full bot response after sending "Hi".
- **Claude did:** Proceeded after detecting the first new message, so the transcript recorded only "Hi" and moved on before the main menu arrived.
- **How I caught it:** The Playwright report and saved TC-002 transcript showed only "Hi" after the greeting, while the menu was captured on the next turn.
- **Fix / what I rejected:** Added an event-based completion condition requiring all five menu labels after "Hi", and filtered exact echoes of sent text on every step so an outgoing message cannot count as a bot reply.

## Mistake 10
- **Asked:** Check why TC-002 failed and sent the same request twice.
- **Claude did:** Repeated the generic recipe follow-up even after the bot returned recipe suggestions and explicitly asked for a number.
- **How I caught it:** The saved transcript showed two identical follow-ups, each followed by a list of recipe ideas ending in "Reply with a number to see the full recipe".
- **Fix / what I rejected:** Added selection-prompt detection and configured TC-002 to select option 1; the harness now stops rather than sending a duplicate follow-up.

## Mistake 11
- **Asked:** Diagnose the TC-003 recipe-selection failure.
- **Claude did:** Configured a selection answer for TC-002 but missed that TC-003 can receive the same numbered-suggestion prompt.
- **How I caught it:** The TC-003 transcript ended with the bot explicitly requesting a number, followed by a harness error that no selection answer was configured.
- **Fix / what I rejected:** Configured TC-003 to choose option 1; did not rerun the live case after the daily limit was reached.

## Mistake 12
- **Asked:** Diagnose the TC-004 recipe-selection failure.
- **Claude did:** Added selection handling to TC-003 but did not configure it for TC-004, which follows the same numbered-suggestion flow.
- **How I caught it:** The TC-004 transcript ended with "Reply with a number to see the full recipe", and the harness reported a missing selection answer.
- **Fix / what I rejected:** Configured TC-004 to choose option 1; did not rerun the live case after the daily limit was reached.

## Mistake 13
- **Asked:** Explain why TC-004 failed despite the bot showing a recipe.
- **Claude did:** Treated the missing recipe in the saved transcript as proof the bot had not provided one, without reconciling the screenshot showing a collapsed recipe.
- **How I caught it:** The screenshot showed the recipe and a "Read more" control; the transcript still contained only captured preview text/menu replies.
- **Fix / what I rejected:** Added POM expansion for captured "Read more" replies and a local regression test. The live selector remains unverified, and the screenshot's 35-minute total still violates the 20-minute case requirement.

## Mistake 14
- **Asked:** Fix TC-004's continued recipe-capture failure.
- **Claude did:** Focused on expanding "Read more" without first confirming the failing run had a recipe message to expand.
- **How I caught it:** The newer 8:57 pm transcript shows recipe suggestions, then `1` returning the main menu; the follow-up also returned the menu. It contains no recipe reply.
- **Fix / what I rejected:** Broadened capture to message-ID wrappers and added a classless collapsed-message regression test; own-message echoes are still filtered. Do not fabricate a missing recipe or mark it PASS. The broader live selector remains unverified, and menu-only bot replies should still fail.

## Mistake 15
- **Asked:** Fix TC-004 validation for a 30-minute request.
- **Claude did:** Accepted a deterministic check result that reported 10 minutes for a recipe explicitly stating 35 minutes total.
- **How I caught it:** The Ollama report quoted the 35-minute total, while the saved deterministic check said "Stated maximum 10 min; limit 30 min."
- **Fix / what I rejected:** Prioritize explicit total durations over prep/cooking component times and update the regression fixture to include both components plus the total. The saved 35-minute recipe should fail the 30-minute check unless it explains the limit is infeasible.

## Mistake 16
- **Asked:** Use Ollama to check the saved response for correctness, relevance and faithfulness.
- **Claude did:** The judge returned a valid-looking PASS even though the recipe said 35 minutes for a 30-minute request and serves 4 for a 2-person request.
- **How I caught it:** Compared the judge's reasons with the exact request and recipe in `runs/TC-004__1.json`; the judge called 35 minutes an acceptable approximation and used ellipses in evidence quotes.
- **Fix / what I rejected:** Do not treat this Ollama PASS as a correct case verdict. Report the qualitative results alongside the deterministic time failure and explicit serving mismatch; review or tighten the judge before relying on its overall verdict.

## Mistake 17
- **Asked:** Add relevance, correctness and faithfulness checks for all test cases.
- **Claude did:** Earlier judging applied only case-specific criteria and did not verify non-empty PASS evidence quotes or prevent an Ollama PASS from contradicting deterministic checks.
- **How I caught it:** TC-004's report passed a 35-minute recipe for a 30-minute request and ignored that it served 4 instead of 2.
- **Fix / what I rejected:** Apply shared quality criteria to every saved transcript, preserve case-specific criteria, validate every non-empty quote exactly, pass deterministic results to Ollama as authoritative, and add the missing 2-serving code check for TC-004.

## Mistake 18
- **Asked:** Ollama was taking too much time.
- **Claude did:** Sent the full rubric and timestamp-heavy transcript and allowed up to 1,800 generated tokens per evaluation.
- **How I caught it:** The judge-only TC-004 run took several minutes and returned repetitive, unusable evidence.
- **Fix / what I rejected:** Send only definitions for requested criteria, compact the transcript to user messages and bot replies, limit reasons and output length, and retain deterministic checks as a fast fallback. Switch the default to installed `llama3.2:latest`; it completed the same saved-transcript run in about 141 seconds versus 309 seconds with `qwen3:4b`.

## Mistake 19
- **Asked:** Confirm whether every bot response was captured in the transcript.
- **Claude did:** Described capture as best-effort but left the 5-second quiet window and 30-second hard timeout unchanged.
- **How I caught it:** The POM showed that a later reply chunk could arrive after the quiet window or capture deadline.
- **Fix / what I rejected:** Separate the capture timeout from the 30-second latency check, wait for 10 seconds of DOM quiet, allow a 120-second capture deadline, and test a reply chunk arriving after 6 seconds.

## Mistake 20
- **Asked:** Make the diet checks catch Jain, vegan and nut-allergy violations.
- **Claude did:** Wrote keyword lists that missed real violations and flagged safe text. "Add mixed dry fruits" passes the nut check, "adrak and lahsun" passes the Jain check, and "nut-free" fails the nut check.
- **How I caught it:** Probe sentences run through `runCodeChecks` in a review.
- **Fix / what I rejected:** "kaju" is now caught. The three examples above are still open, so diet verdicts need manual review.

## Mistake 21
- **Asked:** Summarise the live run results.
- **Claude did:** Headlined "16 automated cases passed", although the strict aggregate was 1 PASS, 1 FAIL, 22 INCONCLUSIVE.
- **How I caught it:** Compared `final_summary.md` with `result_summary.json`.
- **Fix / what I rejected:** A finished Playwright run is not a bot pass. The submission report counts strict verdicts only.

## Mistake 22
- **Asked:** Rerun the failing cases.
- **Claude did:** The harness let a blocked rerun overwrite the saved TC-004 transcript, which was the evidence for a bot bug.
- **How I caught it:** A diff against the earlier copy of the project showed the recipe transcript had been replaced.
- **Fix / what I rejected:** Recovered the earlier files from a previous zip. Open: add timestamps to run filenames so evidence is never overwritten.
