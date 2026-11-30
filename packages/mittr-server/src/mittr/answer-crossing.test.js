import assert from 'node:assert/strict';
import test from 'node:test';

import { createAnswerCrossing } from './answer-crossing.js';

const REPORT = 'The required checks confirm `pwd` is `/Users/techflow/Documents/mittr-office`, branch `feat/headless-server`. I will work on Lane M only.';
const QUESTION = 'The repository is clean on `feat/headless-server`, and I haven\u2019t fetched anything or changed files. I need your choice before proceeding: should I make A7 in the current checkout, or create an isolated worktree?';
const LONG = `Before going on: ${QUESTION} Reply with one of the two and I will start right away.`;
const contentLine = (content) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\n`;
const toolLine = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'edit', arguments: '{}' } }] } }] })}\n\n`;
const bytes = (text) => new TextEncoder().encode(text);

const finishedAnswer = (crossing, sessionId, text) => {
  const answer = crossing.open(sessionId);
  answer.observe(bytes(contentLine(text)));
  answer.close();
};

test('an answer that opens with another session\'s finished answer is crossed', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', REPORT);

  const answer = crossing.open('ses_b');
  assert.equal(answer.observe(bytes(contentLine(REPORT.slice(0, 30)))), 'pending');
  assert.equal(answer.observe(bytes(contentLine(REPORT.slice(30)) + toolLine)), 'crossed');
});

test('the same session repeating its own answer is not crossed', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', REPORT);

  const answer = crossing.open('ses_a');
  assert.equal(answer.observe(bytes(contentLine(REPORT))), 'clean');
});

test('a clean opening does not hide a later shared run', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', REPORT);

  const answer = crossing.open('ses_b');
  assert.equal(answer.observe(bytes(contentLine('The required tests'))), 'clean');
  assert.equal(answer.observe(bytes(contentLine(REPORT))), 'crossed');
});

test('a tool call or a finish with only a short shared opening is clean', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', REPORT);

  const answer = crossing.open('ses_b');
  assert.equal(answer.observe(bytes(contentLine('The required'))), 'pending');
  assert.equal(answer.observe(bytes(toolLine)), 'clean');

  const quiet = crossing.open('ses_c');
  assert.equal(quiet.observe(bytes(toolLine)), 'clean');
});

test('an answer still streaming in another session counts too', () => {
  const crossing = createAnswerCrossing();
  const source = crossing.open('ses_a');
  source.observe(bytes(contentLine(REPORT)));

  const answer = crossing.open('ses_b');
  assert.equal(answer.observe(bytes(contentLine(REPORT))), 'crossed');
  assert.equal(source.observe(bytes(contentLine(' More.'))), 'clean');
});

test('short answers and answers without a session are never compared', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', 'Done.');
  assert.equal(crossing.open(''), null);

  const answer = crossing.open('ses_b');
  assert.equal(answer.observe(bytes(contentLine('Done.'))), 'clean');
});

test('a finished answer is forgotten after ten minutes, and a withheld one is never remembered', () => {
  let clock = 0;
  const crossing = createAnswerCrossing({ now: () => clock });
  finishedAnswer(crossing, 'ses_a', REPORT);
  clock = 5 * 60_000;
  const withheld = crossing.open('ses_b');
  assert.equal(withheld.observe(bytes(contentLine(REPORT))), 'crossed');
  withheld.close();

  clock = 10 * 60_000 + 1;
  const answer = crossing.open('ses_c');
  assert.equal(answer.observe(bytes(contentLine(REPORT))), 'clean');
});

test('an answer the engine stopped reading after its tool calls is still remembered', () => {
  const crossing = createAnswerCrossing();
  const source = crossing.open('ses_a');
  source.observe(bytes(contentLine(REPORT) + toolLine));
  source.close();

  const answer = crossing.open('ses_b');
  assert.equal(answer.observe(bytes(contentLine(REPORT))), 'crossed');
});

test('an answer that opens with the middle of another session\'s answer is crossed', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', QUESTION);

  const answer = crossing.open('ses_b');
  assert.equal(answer.observe(bytes(contentLine(QUESTION.slice(73)) + toolLine)), 'crossed');
});

test('a short whole answer found inside another session\'s answer is crossed, a short shared phrase is not', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', QUESTION);

  const tail = crossing.open('ses_b');
  assert.equal(tail.observe(bytes(contentLine('should I make A7 in the current checkout, or create an isolated worktree?'))), 'pending');
  assert.equal(tail.observe(bytes(toolLine)), 'crossed');

  const phrase = crossing.open('ses_c');
  assert.equal(phrase.observe(bytes(contentLine('I need your choice') + toolLine)), 'clean');
});

test('another session\'s text in the middle of a delivered answer is recorded once, for the session that received it', () => {
  let clock = 1_000;
  const crossing = createAnswerCrossing({ now: () => clock });
  const source = crossing.open('ses_a');
  source.observe(bytes(contentLine(LONG)));

  clock = 3_000;
  const answer = crossing.open('ses_b');
  assert.equal(answer.observe(bytes(contentLine('I checked the adapter wiring first. '))), 'clean');
  clock = 4_000;
  answer.observe(bytes(contentLine(LONG) + toolLine));
  answer.close();
  clock = 5_000;
  source.observe(bytes(contentLine(' Done.')));
  source.close();

  const taken = crossing.takeCrossings('ses_b');
  assert.equal(taken.length, 1);
  assert.equal(taken[0].from, 'ses_a');
  assert.match(taken[0].text, /A7 in the current checkout/);
  assert.deepEqual(crossing.takeCrossings('ses_b'), []);
  assert.deepEqual(crossing.takeCrossings('ses_a'), []);
});

test('content split across lines and chunks is read whole', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', REPORT);

  const answer = crossing.open('ses_b');
  const pieces = REPORT.match(/.{1,7}/g).map(contentLine).join('');
  assert.equal(answer.observe(bytes(pieces)), 'crossed');
});

test('interior overlap detects every offset at 80 characters but not 79', () => {
  for (const length of [79, 80]) {
    const crossing = createAnswerCrossing();
    const shared = 'abcdefghijklmnopqrstuvwxyz0123456789'.repeat(3).slice(0, length);
    finishedAnswer(crossing, 'ses_a', `Source before|${shared}|source after`);
    const answer = crossing.open('ses_b');
    assert.equal(answer.observeAnswer({ choices: [{ message: { content: `Different before:${shared}:different after` } }] }), length === 80 ? 'crossed' : 'clean');
  }
});

test('duplicate user messages are hashed across sessions within 30 seconds only', () => {
  let clock = 0;
  const crossing = createAnswerCrossing({ now: () => clock });
  const messages = [{ role: 'user', content: 'Private objective' }];
  assert.equal(crossing.observeMessage('ses_a', messages), null);
  assert.equal(crossing.observeMessage('ses_a', messages), null);
  assert.deepEqual(crossing.observeMessage('ses_b', messages), { sessionId: 'ses_b', from: 'ses_a', at: 0 });
  clock = 30_001;
  assert.equal(crossing.observeMessage('ses_c', messages), null);
  assert.equal(crossing.observeMessage(null, messages), null);
  assert.equal(crossing.observeMessage('ses_d', [{ role: 'user', content: '' }]), null);
  assert.equal(crossing.observeMessage('ses_e', [...messages, { role: 'assistant', content: 'history' }]), null);
});

test('overlap after the retained prefix is still detected', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', REPORT);
  const answer = crossing.open('ses_b');
  answer.observe(bytes(contentLine('unique destination '.repeat(500))));
  assert.equal(answer.observe(bytes(contentLine(REPORT))), 'crossed');
});

test('different objectives and repeated assistant history do not duplicate a user message', () => {
  const crossing = createAnswerCrossing();
  const message = { role: 'user', content: [{ type: 'text', text: 'First objective' }] };
  assert.equal(crossing.observeMessage('ses_a', [message]), null);
  assert.equal(crossing.observeMessage('ses_b', [{ role: 'user', content: 'Different objective' }]), null);
  assert.equal(crossing.observeMessage('ses_c', [message, { role: 'tool', content: 'result' }]), null);
  assert.equal(crossing.observeMessage('ses_d', [message]).from, 'ses_a');
});
