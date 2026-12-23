import { test } from '../fixtures/testFixtures';
import { getTestCase, runTestCase } from './caseTestSupport';

const testCase = getTestCase('TC-017');

test(`${testCase.id} [${testCase.priority}]: ${testCase.name}`, async ({ whatsapp }) => {
  await runTestCase(testCase, whatsapp);
});
