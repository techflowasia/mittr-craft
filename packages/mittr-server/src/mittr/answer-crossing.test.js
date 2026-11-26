import assert from 'node:assert/strict';
import test from 'node:test';

import { createAnswerCrossing } from './answer-crossing.js';

const REPORT = 'The required checks confirm `pwd` is `/Users/techflow/Documents/mittr-office`, branch `feat/headless-server`. I will work on Lane M only.';
const contentLine = (content) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\n`;
const toolLine = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'edit', arguments: '{}' } }] } }] })}\n\n`;
const bytes = (text) => new TextEncoder().encode(text);

const finishedAnswer = (crossing, sessionId, text) => {
  const answer = crossing.open(sessionId);
  answer.observe(bytes(contentLine(text)));
  answer.close({ keep: true });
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

test('an answer is clean as soon as its opening differs from every other session\'s', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', REPORT);

  const answer = crossing.open('ses_b');
  assert.equal(answer.observe(bytes(contentLine('The required tests'))), 'clean');
  assert.equal(answer.observe(bytes(contentLine(REPORT))), 'clean');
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

test('a finished answer is forgotten after ten minutes, and a discarded one is never remembered', () => {
  let clock = 0;
  const crossing = createAnswerCrossing({ now: () => clock });
  finishedAnswer(crossing, 'ses_a', REPORT);
  const discarded = crossing.open('ses_c');
  discarded.observe(bytes(contentLine(`${REPORT} (other)`.replace('The', 'A'))));
  discarded.close({ keep: false });

  clock = 10 * 60_000 + 1;
  const answer = crossing.open('ses_b');
  assert.equal(answer.observe(bytes(contentLine(REPORT))), 'clean');
  const other = crossing.open('ses_d');
  assert.equal(other.observe(bytes(contentLine(`${REPORT} (other)`.replace('The', 'A')))), 'clean');
});

test('content split across lines and chunks is read whole', () => {
  const crossing = createAnswerCrossing();
  finishedAnswer(crossing, 'ses_a', REPORT);

  const answer = crossing.open('ses_b');
  const pieces = REPORT.match(/.{1,7}/g).map(contentLine).join('');
  assert.equal(answer.observe(bytes(pieces)), 'crossed');
});
