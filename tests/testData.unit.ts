import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { testCases } from '../utils/testData';

const workbookCaseIds = [
  'TC-001', 'TC-002', 'TC-003', 'TC-004', 'TC-005',
  'TC-006', 'TC-007', 'TC-008', 'TC-009', 'TC-010',
  'TC-011', 'TC-012', 'TC-017', 'TC-019', 'TC-020',
  'TC-022', 'TC-023', 'TC-024', 'TC-025', 'TC-026',
  'TC-027', 'TC-030', 'TC-031', 'TC-032', 'TC-033',
  'TC-034', 'TC-038', 'TC-039', 'TC-041', 'TC-042',
  'TC-044',
];

assert.deepEqual(
  testCases.map(testCase => testCase.id),
  workbookCaseIds,
  'cases.yaml must match the 31-case workbook baseline.',
);

const tc004 = testCases.find(testCase => testCase.id === 'TC-004');
assert.equal(tc004?.name, 'Requested preparation time is respected');
assert.equal(
  tc004?.steps.some(step => 'send' in step && step.send.includes('20 minutes')),
  true,
  'TC-004 must use the workbook 20-minute constraint.',
);

const tc010 = testCases.find(testCase => testCase.id === 'TC-010');
assert.equal(tc010?.name, 'Conversation works in English');

const tc011 = testCases.find(testCase => testCase.id === 'TC-011');
assert.equal(tc011?.name, 'Conversation works in Hindi');

const tc012 = testCases.find(testCase => testCase.id === 'TC-012');
assert.equal(tc012?.name, 'Conversation works in Marathi');

const openTextMacro = testCases
  .flatMap(testCase => testCase.steps)
  .find(step => 'use' in step && step.use === 'OPEN_TEXT');
assert.ok(openTextMacro, 'OPEN_TEXT macro must exist.');

const openTextYaml = fs.readFileSync(
  path.join(process.cwd(), 'test-data', 'cases.yaml'),
  'utf8',
);
assert.match(
  openTextYaml,
  /OPEN_TEXT:\s+\[\{send:\s*"Hi"\},\s*\{send:\s*"Exo Recipe Magic Box"\},\s*\{send:\s*"0"\},\s*\{send:\s*"English"\}\]/,
  'OPEN_TEXT must switch the recipe flow to English before dish requests.',
);

assert.equal(
  testCases.find(testCase => testCase.id === 'TC-002')
    ?.steps.some(step => 'send' in step && step.await_recipe && step.reply_contains_all),
  false,
  'TC-002 await_recipe must let the numbered-suggestion resolver control completion.',
);
assert.equal(
  testCases.find(testCase => testCase.id === 'TC-003')
    ?.steps.some(step => 'send' in step && step.await_recipe && step.reply_contains_all),
  false,
  'TC-003 await_recipe must let the numbered-suggestion resolver control completion.',
);

const automatedIds = testCases
  .filter(testCase => !testCase.manual)
  .map(testCase => testCase.id);
for (const caseId of automatedIds) {
  const specPath = path.join(process.cwd(), 'tests', `${caseId}.spec.ts`);
  assert.ok(
    fs.existsSync(specPath),
    `${caseId} is automated but its Playwright spec is missing.`,
  );
}

for (const entry of fs.readdirSync(path.join(process.cwd(), 'tests'))) {
  if (!/^TC-\d+\.spec\.ts$/.test(entry)) {
    continue;
  }
  const caseId = entry.replace(/\.spec\.ts$/, '');
  assert.ok(
    automatedIds.includes(caseId),
    `Stale or manual spec ${entry} is not in the automated workbook baseline.`,
  );
}

for (const fileRelativePath of [
  'fixtures/testFixtures.ts',
  'scripts/login.ts',
]) {
  const source = fs.readFileSync(path.join(process.cwd(), fileRelativePath), 'utf8');
  assert.match(
    source,
    /channel:\s*['"]chrome['"]/,
    `${fileRelativePath} must launch regular Google Chrome instead of Playwright's unsupported headless Chromium build.`,
  );
}

console.log('Test-data workbook sync checks passed.');
