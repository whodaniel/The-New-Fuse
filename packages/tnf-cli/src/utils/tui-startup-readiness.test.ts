import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertCanonicalTuiOnboard,
  prepareTuiAgent,
  runCanonicalOnboardAttempt,
} from './tui-startup-readiness.js';

test('a failed canonical attempt never marks onboarding complete; a retry may succeed', async () => {
  let completed = false;
  const failure = new Error('pinned package manager mismatch');
  const markComplete = () => { completed = true; };
  const first = await runCanonicalOnboardAttempt(async () => { throw failure; }, markComplete);
  assert.deepEqual(first, { ok: false, error: failure });
  assert.equal(completed, false);
  const second = await runCanonicalOnboardAttempt(async () => {}, markComplete);
  assert.deepEqual(second, { ok: true });
  assert.equal(completed, true);
});

test('onboarding failure blocks TUI provider creation and the oneshot prerequisite', async () => {
  let createCalled = false;
  await assert.rejects(
    prepareTuiAgent(async () => false, async () => {
      createCalled = true;
      return { hasCompletionCredentials: () => true };
    }),
    /Turn Zero failed/
  );
  assert.equal(createCalled, false);
  assert.throws(() => assertCanonicalTuiOnboard(false), /no model-ready agent was started/);
});

test('passing Turn Zero is not provider readiness', async () => {
  await assert.rejects(
    prepareTuiAgent(async () => true, async () => ({ hasCompletionCredentials: () => false })),
    /no completion provider credentials/
  );
  const client = { hasCompletionCredentials: () => true };
  assert.equal(await prepareTuiAgent(async () => true, async () => client), client);
});
