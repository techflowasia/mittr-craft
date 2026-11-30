import assert from 'node:assert/strict';
import test from 'node:test';

import { deferralStatement, stopStatement } from './stop-report.js';
import { read, say, step } from './test-records.js';

const turn = (...texts) => [step(read('a.ts')), ...texts.map((text) => step(say(text)))];

test('the final report identifies deferred work in English and Thai', () => {
  for (const text of ["I'll continue when the build returns.", 'Next I will run the checks.', 'I will resume the tests.', 'Two gaps to cover next.', 'Once the build returns, I can finish.', 'จะทำต่อเมื่อ build เสร็จ', 'ต่อไปจะทดสอบ']) {
    assert.equal(deferralStatement(turn(text)), text);
  }
  assert.equal(deferralStatement(turn("I'll continue later.", 'Done.')), null);
  assert.equal(deferralStatement(turn('Done. Nothing remains.')), null);
});

test('a report that says the agent had to stop names that sentence', () => {
  const records = turn('Looking at G17R.', 'I had to stop at G17R: the jest config cannot load. I made no commits or progress ticks.\nDone: nothing');
  assert.equal(stopStatement(records), 'I had to stop at G17R: the jest config cannot load.');
});

test('blocked, cannot continue and no progress all count, wherever the sentence sits', () => {
  assert.equal(stopStatement(turn('Blocked before implementation: the checked-out branch is studio-office-live, not feat/headless-server.')), 'Blocked before implementation: the checked-out branch is studio-office-live, not feat/headless-server.');
  assert.equal(stopStatement(turn('Done: M1.\nRemaining: M2. I cannot continue without the Rust toolchain.')), 'I cannot continue without the Rust toolchain.');
  assert.equal(stopStatement(turn('After an hour I made no progress on the flaky test.')), 'After an hour I made no progress on the flaky test.');
  assert.equal(stopStatement(turn("I'm blocked on the missing API key.")), "I'm blocked on the missing API key.");
});

test('only the final report counts, not what the agent said earlier in the turn', () => {
  assert.equal(stopStatement(turn('I had to stop the dev server first.', 'Done: M1 and M2.\nVerified: 12 tests pass.\nRemaining: M3.\nNeeds from the user: nothing')), null);
});

test('a report that says nothing blocks it is no stop', () => {
  assert.equal(stopStatement(turn('Done: M1.\nRemaining: M2.\nBlocked: nothing.\nNeeds from the user: nothing')), null);
  assert.equal(stopStatement(turn('I am not blocked; continuing with M2 next.')), null);
  assert.equal(stopStatement(turn('No blockers. M2 is next.')), null);
  assert.equal(stopStatement([step(read('a.ts'))]), null);
});
