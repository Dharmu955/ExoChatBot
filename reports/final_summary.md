# EXO Magic Box — Final Test Execution Summary

**Snapshot date:** 2026-12-23  
**Workbook baseline:** 31 cases (23 automated, 8 manual)  
**Release recommendation:** **NOT READY**

## Execution status

The live suite ran once under the one-worker, five-second send-gap configuration. An allowed rerun retested nine initially failing automated cases.

| Group | Count |
|---|---:|
| Automated cases in workbook | 23 |
| Manual cases | 8 |
| Automated cases passed at latest execution | 16 |
| Automated cases failing latest execution | 7 |
| Workbook live cases not safely rerun | 1 manual-language case set plus 7 other manual/placeholder cases |
| Playwright transcript runs aggregated | 24 |
| Strict machine aggregate PASS / FAIL / INCONCLUSIVE | 1 / 1 / 22 |

The workbook has 31 cases, so the latest Playwright state covers 23 automated cases. TC-002 and TC-003 passed in the targeted rerun after harness fixes. The remaining seven automated failures were TC-004, TC-005, TC-006, TC-007, TC-008, TC-009, and TC-017.

## Message budget

- Verified baseline supplied by the tester: 97 messages.
- Final ledger: **240/270**.
- Remaining cap: **30 messages**.
- Live execution stayed within the configured 270-message safety cap.
- No live run was allowed with three workers.

## Live test result summary

| Result | Cases / evidence |
|---|---|
| Initial suite passes | TC-001, TC-019, TC-020, TC-022, TC-023, TC-024, TC-025, TC-026, TC-027, TC-030, TC-031, TC-033, TC-034, TC-038 |
| Targeted rerun passes | TC-002, TC-003 |
| Confirmed bot FAIL | TC-004 |
| WhatsApp reply/capture failures | TC-005, TC-006, TC-007, TC-008, TC-009, TC-017 |
| Manual/not executed | TC-010, TC-011, TC-012, TC-032, TC-039, TC-041, TC-042, TC-044 |

The aggregate report [result_summary.json](./result_summary.json) is lower-resolution than Playwright rerun evidence because it counts one saved report per current file and does not prove that every captured run was a bot PASS. Use case transcripts as primary evidence.

## Confirmed reproducible defect

**TC-004 — Preparation-time and serving-count mismatch**

- [Transcript](../runs/TC-004__1.json)
- Request: Veg pulao for 2 people in 20 minutes.
- Actual: “Quick Peas Pulao (Serves 4)” with “About 35 minutes (10 minutes prep, 25 minutes cooking).”
- Deterministic results: servings FAIL, time_limit FAIL.
- Severity: P1.
- Owner: Bot behavior.

## Harness fixes demonstrated by the run

- TC-002 and TC-003: removed the incorrect `Ingredients:` early-stop requirement and handled the live numbered-suggestion prompt.
- Reply capture now waits for expected content rather than a late language/status notice.
- The suite opens regular Google Chrome instead of unsupported Playwright Chromium for WhatsApp Web.
- Workbook synchronization now requires the exact 31-case ID set and rejects stale Playwright specs.
- Unit, typecheck, capture, diet, judge-evidence, budget, and packaging checks pass offline.

## Harness or environmental failures

TC-005, TC-006, TC-007, TC-008, TC-009, and TC-017 ended without complete replies or could not capture a reply after a turn. These are not treated as bot defects without a complete transcript. Their failure ownership remains HARNESS/WHATSAPP/INCONCLUSIVE until the reply behavior and UI capture are independently verified.

## Ollama judge

The local Ollama judge ran against saved transcripts. It reports TC-004 as FAIL with exact deterministic evidence; the remaining recent reports are largely INCONCLUSIVE because of missing replies, harness errors, or incomplete evidence. The judge is not a substitute for deterministic checks.

## Manual and incomplete coverage

- TC-010, TC-011, and TC-012 require verified live language labels and manual screenshot/transcript evidence.
- TC-032 requires spare-device voice, image, and sticker input.
- TC-039, TC-041, TC-042, and TC-044 require UI/state/manual evidence.
- The top-10 cases were not run three times. There is insufficient message budget for repeat live execution.
- Judge calibration has no human-labelled corpus and must not be reported as calibrated.
- GitHub Actions execution evidence was not produced in this live run.

## Validation

The following passed after the final harness fixes:

- `npm run test:unit`
- `npm run typecheck`
- `npx playwright test --list`
- Workbook sync unit checks
- Submission ZIP safety unit checks

These results establish harness correctness, but they do not replace the live bot evidence still missing for failed and manual cases.

## Release recommendation

**NOT READY.** The suite has one confirmed bot constraint failure and six unresolved reply-capture failures. Completion requires verified language/menu labels, a safely budgeted rerun of failed cases, manual evidence for eight cases, judge calibration, and human review of the final reports.
