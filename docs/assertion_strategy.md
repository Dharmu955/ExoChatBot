# Assertion strategy

## Playwright deterministic assertions

`tests/exo.spec.ts` uses Playwright `expect.soft` for each check returned by `runCodeChecks`. A check passes only when its status is exactly `PASS`. Both `FAIL` and `INCONCLUSIVE` fail the test, while soft assertions allow the remaining checks to execute and report together. Harness interaction errors are asserted separately so they are not misreported as bot-quality failures.

## Ollama judge assertions

`scripts/judge.ts` validates the local Ollama response before writing a report:

- response must be valid JSON with the required fields and allowed enum values;
- returned `case_id` must match the transcript;
- every configured criterion must occur exactly once, with no extra criteria;
- every `FAIL` criterion must provide a verbatim quote found in the bot transcript;
- overall `FAIL` must agree with criterion-level failures;
- `FAIL` and `INCONCLUSIVE` reports cause a non-zero process exit code.

Ollama is the only LLM provider. The judge does not call a cloud LLM API.
