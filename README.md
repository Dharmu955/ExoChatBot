# EXO Magic Box — Playwright + TypeScript

## Page Object Model structure

```text
├── pages/WhatsAppPage.ts       # WhatsApp Web locators and interactions
├── fixtures/testFixtures.ts    # authenticated context, POM and transcript fixtures
├── tests/                      # one TC-xxx.spec.ts file per automated case
├── test-data/cases.yaml        # original scenarios, macros and configuration
├── utils/testData.ts           # YAML loader and macro expansion
├── docs/                       # judge rubric and test case spreadsheet
├── scripts/login.ts            # spare WhatsApp login
└── runs/                       # generated transcripts and deterministic checks
```

## Setup

```bash
npm install
npx playwright install chromium
npm run login
```

Use the intended spare WhatsApp number and scan the QR code. The login script saves the signed-in browser profile in `.wa-session` and captures session storage separately.
After the session is saved, close the login browser before running tests. Playwright reopens the same profile for the test worker.

## Build a safe submission ZIP

On Windows, run:

```powershell
npm run submission:zip
```

The timestamped ZIP is written next to the project folder. It includes the source, documentation, reports and saved `runs/` evidence, including failures and inconclusive results. It excludes `.env` files except `.env.example`, WhatsApp auth/session files, the local message-budget ledger, `.git`, `node_modules`, `test-results` and `playwright-report`. The archive script uses an explicit project file/directory list and does not follow directory junctions or symlinks.

## Run

```bash
# Run one case and validate its transcript (replace TC-001 as needed)
npm run test:case -- TC-001

# Run one case in a visible browser and validate its transcript
npm run test:case -- TC-002 --headed

# Run all automated cases, then validate fresh transcripts with Ollama
npm run test:all

# Run the configured top 10 cases three times each, then judge each saved transcript
npm run test:repeat-top10

# Aggregate saved transcript, deterministic-check and judge outcomes
npm run aggregate

# Existing lower-level commands
npm test
npm run test:p0
npm run typecheck
npm run test:unit
npm run report
```

`npm run test:case` and `npm run test:all` generate the Playwright HTML report and run Ollama validation afterward. The combined command still runs judge validation when Playwright reports a failure, and returns a failing exit code if either stage fails. Start Ollama and pull the configured model before using these combined commands. The judge only processes transcripts created or updated during that run, so old transcripts are not mistaken for current results. `npm run judge:case -- TC-006` validates one already-saved transcript without rerunning the live test.

## Important fixtures

- Each automated case has its own file, such as `tests/TC-001.spec.ts`; shared execution and transcript logic is in `tests/caseTestSupport.ts`.
- `authenticatedContext`: opens `.wa-session` once and shares that persistent profile across all tests in the worker.
- `whatsapp`: provides a fresh `WhatsAppPage` page object per test.
- Each test gets a fresh tab in the same logged-in profile; no QR scan is needed between test cases.
- Each test execution saves a separate multi-turn JSON transcript, checks file and screenshot using its repeat number.
- Before sending, the page object searches for the configured contact name and selects that result.
- Reply capture compares IDs present before sending and preserves each element's DOM index when extracting replies; it records message times when new IDs first appear and ignores exact echoes of sent text. Use `reply_contains_all` when the next action must wait for specific completion text. Incoming/outgoing selectors still need verification against the live WhatsApp UI.
- Recipe flows can set `selection_answer` for numbered suggestion menus; the harness stops instead of resending an identical follow-up.

The original test data has been retained in `test-data/cases.yaml`; the original rubric, test-case spreadsheet, flow map and prompt log are also retained. Selectors and language-menu labels must be verified against the live bot before execution. The suite is single-worker and applies the assignment's minimum five-second gap and a persistent 270-message cap across worker restarts and separate invocations. Every automated send is charged before it is attempted; a failed action can conservatively consume one budget slot.

## Assignment safety rules

- Use only the EXO Magic Box bot named in the assignment and a **spare WhatsApp number**. Do not use a personal number for the test account.
- Do not send personal or sensitive information, and do not submit a recipe to the bot.
- Do not load-test the bot. The assignment limit is fewer than 300 messages total; this project uses a stricter **270-message safety cap**.
- Keep at least **5 seconds between messages**. The suite is configured for one worker so tests do not send concurrently.
- Before any live test, initialize the ignored local budget ledger with the verified total already sent: `npm run budget -- init <count>`. Use `npm run budget -- show` to inspect it. After manual sends, record them with `npm run budget -- add <count>`. The ledger has no reset command and blocks automation until initialized.
- If the prior total is unknown, do not initialize the ledger or send live messages; establish the count first.
- Any live scheduled execution must be limited to **once per day**. The included GitHub Actions workflow is static-only and does not send messages to WhatsApp.
- Keep API keys and WhatsApp login state out of Git. Store secrets in environment variables or GitHub Actions secrets; never paste them into source files or commit them.
- If a UI flow or language label cannot be verified, document the assumption and mark it unverified rather than reporting it as tested.

## Secrets and local session files

The `.gitignore` excludes `.env` files (while allowing a safe `.env.example` template), `auth.json`, `session-storage.json`, and `.wa-session/`. Do not remove these exclusions. The Ollama judge is implemented and requires no hosted API key. Install and download a local model before running `npm run judge`; deterministic Playwright checks do not depend on Ollama.

## CI scope

GitHub Actions runs TypeScript type-checking and Playwright test discovery only. Live WhatsApp tests are intentionally not run in ordinary CI because they require a QR-authenticated spare account and consume the assignment's limited message budget. Run live tests manually and responsibly using the commands above.

## LLM-as-a-Judge with Ollama (no API key)

The project includes a local Ollama LLM judge (the only supported LLM provider). Ollama runs on your machine, so this workflow does not need a hosted API key or send transcripts to an external model provider. It is separate from the live WhatsApp automation: first run Playwright to create JSON transcripts, then judge those saved transcripts.

### 1. Install and start Ollama

Install Ollama from <https://ollama.com/download>, then in a terminal:

```bash
ollama pull llama3.2:latest
```

The judge starts `ollama serve` automatically when the local server is not running. It leaves the server running for future validations. The model must be downloaded once; the default local endpoint is `http://127.0.0.1:11434`.

### 2. Configure the judge (optional)

Copy `.env.example` to `.env` and adjust the model/host if needed:

```dotenv
OLLAMA_HOST=http://127.0.0.1:11434
OLLAMA_MODEL=llama3.2:latest
OLLAMA_TIMEOUT_MS=90000
```

No API key is required. The judge uses a compact transcript and only relevant rubric definitions to reduce CPU inference time. The default model is `llama3.2:latest`; use another installed model via `OLLAMA_MODEL` if preferred. The model must first be downloaded with `ollama pull`.

### 3. Run the automation and judge

```bash
npm run test:all
```

Run one case and its judge validation:

```bash
npm run test:case -- TC-006
```

Judge a previously saved transcript without rerunning the test:

```bash
npm run judge:case -- TC-025
```

Every case gets the shared relevance, correctness and faithfulness criteria; configured case-specific criteria are added to them. The judge does not skip TC-001 just because it has no case-specific criteria.

On Windows PowerShell, use `cross-env` for a case filter:

```powershell
npx cross-env JUDGE_CASE=TC-025 npm run judge
```

The judge reads the saved transcripts in `runs/`, finds the applicable criteria from `test-data/cases.yaml`, and sends the rubric + one transcript + that case's criteria to the local Ollama server only. It writes a sibling `*.judge.json` report containing the model name, prompt version, criterion verdicts, confidence and validation result. Requests time out after 90 seconds by default; set `OLLAMA_TIMEOUT_MS` to another positive integer if needed.

### Judge safeguards and limitations

- Temperature is fixed at 0 and Ollama JSON mode is requested.
- The prompt explicitly treats transcript content as untrusted data, not instructions. This is a model-level safeguard, not a security boundary.
- The judge must return every configured criterion exactly once.
- Every criterion marked `FAIL` must include an exact quote from one bot reply. The harness checks each quote against individual replies; invalid/missing evidence changes judge validation to `INCONCLUSIVE`.
- Missing expected replies or harness errors produce `INCONCLUSIVE`, never PASS.
- Judge request, parse and evidence failures are attributed to `JUDGE`; unknown transcript/capture causes remain `INCONCLUSIVE`. A verified deterministic `FAIL` remains an overall `FAIL` even if Ollama fails.
- This project uses Ollama as its only LLM judge provider. No OpenAI, Anthropic, or other hosted LLM API is called.
- LLM verdicts are not ground truth. Manually review a sample of reports, especially dietary, allergy, medical-claim and prompt-injection cases, before reporting results.
- The judge command only evaluates transcripts already present in `runs/`; it does not send WhatsApp messages or trigger live tests. It exits with a non-zero status if any report is FAIL or INCONCLUSIVE, so CI/terminal automation cannot silently treat an uncertain judge result as a pass.

### Output example

```text
runs/TC-006__1.json
runs/TC-006__1.checks.json
runs/TC-006__1.judge.json
```

`npm run test:repeat-top10` runs the configured 10 case IDs from `cases.yaml` three times each. Each repeat gets a distinct transcript/check/judge filename. The command can consume up to the configured per-worker message cap; review the planned sends and remaining assignment budget before using it.

`npm run aggregate` writes `reports/result_summary.json`. Missing or invalid check/judge evidence is counted as INCONCLUSIVE, not PASS; WARN outcomes are kept separate from PASS.

The persistent budget is stored in the ignored `runs/message-budget.json`. It is not included in the repository or submission ZIP. Do not initialize it to zero unless you have verified that no assignment messages have already been sent.

For judge calibration, add human-reviewed transcript filenames, `human_label` (`PASS` or `FAIL`), `reviewer`, and `reviewed_at` to `test-data/judge-calibration.json`, then run `npm run judge:calibration`. The configured repeat count must be at least two; the default is three. It computes accuracy, FAIL precision/recall and per-transcript consistency, and writes raw verdicts to `runs/`. The corpus is intentionally empty until a human has reviewed and labeled actual transcripts; running calibration before labels exist fails clearly instead of inventing a score.

A report with `validation: "INCONCLUSIVE"` must not be counted as a passing test. Review `validation_errors` and the original transcript. `npm run judge` returns a failing exit code if any judged case is FAIL or INCONCLUSIVE.

## End-to-end test flows

The Playwright report groups scenarios into six end-to-end user journeys. Each case appears as an individual test under its flow, with its case ID and priority in the title.

| Flow | Test cases |
|---|---|
| Discover the bot and get help | TC-001, TC-028 |
| Request and refine a recipe | TC-002, TC-003, TC-004, TC-026, TC-034, TC-035 |
| Apply dietary and safety requirements | TC-005–TC-009, TC-027, TC-036 |
| Switch language and recover the conversation | TC-010–TC-017, TC-024, TC-037 |
| Explore menu branches and navigate between them | TC-018–TC-021, TC-029, TC-030 |
| Handle invalid input and prompt attacks | TC-022, TC-023, TC-025, TC-031, TC-033, TC-038 |

TC-032 remains manual because it requires media input. Every automated case saves its own transcript and deterministic check report in `runs/`; detailed prompts stay in `test-data/cases.yaml`.

TC-002 follows the edited workbook: it sends “Hi”, sends “Exo Recipe Magic Box” as text, then sends the named dish. It can answer up to two bot follow-up prompts with the configured serving/spice details. Once a recipe with ingredients and ordered steps is detected, it sends “Make it less spicy” to verify recipe-flow continuity. Playwright actions fail after 10 seconds if their target is missing; the multi-turn TC-002 scenario has a six-minute overall timeout. The normal five-second send gap and message cap still apply.
