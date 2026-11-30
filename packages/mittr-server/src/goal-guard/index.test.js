import assert from 'node:assert/strict';
import test from 'node:test';

import { STALLED_TURN_LIMIT } from './loop-signs.js';
import { createGoalGuard } from './index.js';
import { edit, noopEdit, read, say, shell, step } from './test-records.js';

const SESSION = 'ses_1';
const input = (extra = {}) => ({ sessionId: SESSION, directory: '/repo', goalId: 'goal_1', resumed: false, ...extra });
const silent = { warn: () => {} };

test('deferrals force three continuations per goal, cache one turn, then notify and block', async () => {
  let key = 0;
  const notices = [];
  const guard = createGoalGuard({
    logger: silent, watchEveryMs: 0, probe: async () => null, sweep: async () => {},
    readTurn: async () => ({ key, records: [step(say("I'll continue with the remaining tests."))] }),
    notify: async (notice) => { notices.push(notice); },
  });
  for (key = 0; key < 3; key += 1) {
    const answer = await guard.review(input());
    assert.equal(answer.continue, true);
    assert.match(answer.note, /^Continue now: .*remaining tests/);
    assert.deepEqual(await guard.review(input()), answer);
  }
  assert.match((await guard.review(input())).block, /^deferred work:/);
  assert.equal(notices.length, 1);
  assert.match(notices[0].body, /remaining tests/);
  assert.equal((await guard.review(input({ goalId: 'goal_2' }))).continue, true);
});

test('completion requires tracked changes to be committed, with two reminders then blocked', async () => {
  let key = 0;
  let dirty = true;
  const guard = createGoalGuard({
    logger: silent, watchEveryMs: 0, probe: async () => null, sweep: async () => {},
    readTurn: async () => ({ key, records: [step(say('Done.'))] }),
    trackedChanges: async () => dirty,
  });
  const asked = input({ completing: true });
  for (key = 0; key < 2; key += 1) {
    const answer = await guard.review(asked);
    assert.equal(answer.continue, true);
    assert.match(answer.note, /Commit or revert the tracked changes before finishing/);
    assert.deepEqual(await guard.review(asked), answer);
  }
  assert.equal((await guard.review(asked)).block, 'uncommitted changes');
  key += 1;
  dirty = false;
  assert.equal((await guard.review(asked)).continue, undefined);
});

test('the clean-worktree check is completion-only and can be disabled', async () => {
  for (const [completing, enabled] of [[false, true], [true, false]]) {
    let checks = 0;
    const guard = createGoalGuard({
      logger: silent, watchEveryMs: 0, probe: async () => null, sweep: async () => {},
      readTurn: async () => ({ key: 'done', records: [step(say('Done.'))] }),
      trackedChanges: async () => { checks += 1; return true; },
      requireCleanWorktree: () => enabled,
    });
    assert.deepEqual(await guard.review(input({ completing })), { note: '' });
    assert.equal(checks, 0);
  }
});

test('resuming cannot complete with tracked changes still uncommitted', async () => {
  const guard = createGoalGuard({
    logger: silent, watchEveryMs: 0, probe: async () => null, sweep: async () => {},
    readTurn: async () => ({ key: 'done', records: [step(say('Done.'))] }),
    trackedChanges: async () => true,
  });
  assert.equal((await guard.review(input({ resumed: true, completing: true }))).continue, true);
});

const loopingTurn = (key) => {
  const records = [];
  for (let index = 0; index < 4; index += 1) records.push(step(shell('npx jest lead.spec.ts', 'FAIL lead.spec.ts\nTests: 1 failed', 1), { start: 't0', end: 't0' }));
  return { key, records };
};
const healthyTurn = (key, round = 0) => ({
  key,
  records: [
    step(read('lead.ts'), { start: `t${round}`, end: `t${round}` }),
    step(edit('lead.ts', `a${round}`, `a${round + 1}`), { start: `t${round}`, end: `t${round + 1}` }),
    step(shell('npx jest lead.spec.ts'), { start: `t${round + 1}`, end: `t${round + 1}` }),
  ],
});
const idleTurn = (key) => ({ key, records: [step(read('progress.md'))] });

const PERSON = 'Please also check the docs.';

const ciWaitTurn = (key) => ({
  key,
  records: Array.from({ length: 8 }, () => step(shell('gh run view 123 --json status', '{"status":"in_progress"}', 0), { start: 't0', end: 't0' })),
});

const guardWith = (turns, { probe = async () => null, logger = silent, sweep = async () => {}, remove = async () => {}, takeCrossings = () => [] } = {}) => {
  let index = 0;
  let sentNote = '';
  const readTurn = async () => {
    const { delivered = true, ...turn } = turns[Math.min(index++, turns.length - 1)];
    return { opener: delivered ? `The session goal is still open.\n\n${sentNote}\n\nWork autonomously.` : PERSON, ...turn };
  };
  const guard = createGoalGuard({ readTurn, probe, sweep, remove, logger, takeCrossings });
  return {
    ended: guard.ended,
    review: async (asked) => {
      const answer = await guard.review(asked);
      sentNote = answer.note ?? '';
      return answer;
    },
  };
};

test('a normal turn continues with no note', async () => {
  const guard = guardWith([healthyTurn('msg_a')]);

  assert.deepEqual(await guard.review(input()), { note: '' });
});

test('the first looping turn gets a plain warning, the next one blocks the goal with a readable reason', async () => {
  const guard = guardWith([loopingTurn('msg_a'), loopingTurn('msg_b')]);

  const first = await guard.review(input());
  const second = await guard.review(input());

  assert.match(first.note, /ran the same command "npx jest lead\.spec\.ts" 4 times, failing the same way, with no file changed in between/);
  assert.match(first.note, /Change your approach/);
  assert.match(first.note, /stop and report/);
  assert.equal(first.block, undefined);
  assert.deepEqual(second, { block: 'looping: same command "npx jest lead.spec.ts" 4 times' });
});

test('a warning that never reached the agent does not count toward a block', async () => {
  const guard = guardWith([loopingTurn('msg_a'), { ...loopingTurn('msg_b'), delivered: false }, loopingTurn('msg_c')]);

  await guard.review(input());
  const undelivered = await guard.review(input());
  const delivered = await guard.review(input());

  assert.equal(undelivered.block, undefined);
  assert.match(undelivered.note, /Loop check/);
  assert.match(delivered.block, /^looping: same command "npx jest lead\.spec\.ts" 4 times/);
});

test('a good turn between two looping ones starts the count again', async () => {
  const guard = guardWith([loopingTurn('msg_a'), healthyTurn('msg_b'), loopingTurn('msg_c')]);

  await guard.review(input());
  await guard.review(input());
  const third = await guard.review(input());

  assert.equal(third.block, undefined);
  assert.match(third.note, /4 times/);
});

test('reviewing the same turn again does not count it twice', async () => {
  const guard = guardWith([loopingTurn('msg_a'), loopingTurn('msg_a')]);

  const first = await guard.review(input());
  const again = await guard.review(input());

  assert.deepEqual(again, first);
});

test('a resumed goal gets a fresh count and its old turn is not judged again', async () => {
  const guard = guardWith([loopingTurn('msg_a'), loopingTurn('msg_b'), loopingTurn('msg_b'), loopingTurn('msg_c')]);

  await guard.review(input());
  assert.ok((await guard.review(input())).block);
  assert.deepEqual(await guard.review(input({ resumed: true })), { note: '' });
  const afterResume = await guard.review(input());

  assert.equal(afterResume.block, undefined);
  assert.match(afterResume.note, /4 times/);
});

test('a new goal on the session starts from nothing', async () => {
  const guard = guardWith([loopingTurn('msg_a'), loopingTurn('msg_b')]);

  await guard.review(input());
  const other = await guard.review(input({ goalId: 'goal_2' }));

  assert.equal(other.block, undefined);
});

test('turns without a changed file or a new commit count up to a stall', async () => {
  const head = 'c1';
  const tree = 'tree1';
  const probe = async () => ({ head, tree, refs: [] });
  const turns = Array.from({ length: STALLED_TURN_LIMIT + 1 }, (_, index) => idleTurn(`msg_${index}`));
  const guard = guardWith(turns, { probe });

  const answers = [];
  for (let index = 0; index < turns.length; index += 1) answers.push(await guard.review(input()));

  assert.deepEqual(answers.slice(0, STALLED_TURN_LIMIT - 1), Array(STALLED_TURN_LIMIT - 1).fill({ note: '' }));
  assert.match(answers[STALLED_TURN_LIMIT - 1].note, /changed no file and committed nothing in 3 runs in a row/);
  assert.equal(answers[STALLED_TURN_LIMIT].block, undefined);
  assert.match(answers[STALLED_TURN_LIMIT].note, /4 runs in a row/);
});

test('a stall blocks only together with a repeat, no-op edit or failure sign', async () => {
  const probe = async () => ({ head: 'c1', tree: 'tree1', refs: [] });
  const turns = [idleTurn('msg_0'), idleTurn('msg_1'), idleTurn('msg_2'), loopingTurn('msg_3')];
  const guard = guardWith(turns, { probe });

  for (let index = 0; index < 3; index += 1) await guard.review(input());
  const answer = await guard.review(input());

  assert.equal(answer.block, 'looping: same command "npx jest lead.spec.ts" 4 times, no file changed and no commit in 4 turns');
});

test('a goal that waits on CI is never blocked, only reminded that nothing changed', async () => {
  const probe = async () => ({ head: 'c1', tree: 'tree1', refs: [] });
  const guard = guardWith(Array.from({ length: 8 }, (_, index) => ciWaitTurn(`msg_${index}`)), { probe });

  for (let index = 0; index < 8; index += 1) {
    const answer = await guard.review(input());
    assert.equal(answer.block, undefined);
    assert.doesNotMatch(answer.note, /ran the same/);
  }
});

test('a finished or cleared goal takes its checkpoints with it', async () => {
  const removed = [];
  const remove = async (directory, sessionId) => { removed.push([directory, sessionId]); };
  const guard = guardWith([healthyTurn('msg_a')], { remove });

  await guard.review(input({ directory: '/work/repo' }));
  await guard.ended({ sessionId: SESSION, directory: '', reason: 'complete' });
  await guard.ended({ sessionId: 'ses_unknown', directory: '', reason: 'cleared' });
  await guard.ended({ sessionId: 'ses_other', directory: '/other', reason: 'cleared' });

  assert.deepEqual(removed, [['/work/repo', SESSION], ['/other', 'ses_other']]);
});

test('old checkpoints are swept once per folder after the server starts', async () => {
  const swept = [];
  const guard = guardWith([healthyTurn('msg_a'), healthyTurn('msg_b', 1), healthyTurn('msg_c', 2)], { sweep: async (directory) => { swept.push(directory); } });

  await guard.review(input({ directory: '/one' }));
  await guard.review(input({ directory: '/one' }));
  await guard.review(input({ directory: '/two', sessionId: 'ses_2' }));

  assert.deepEqual(swept, ['/one', '/two']);
});

test('a new commit or a changed work tree is progress even when the turn shows no edit', async () => {
  const states = [
    { head: 'c1', tree: 'tree1' },
    { head: 'c2', tree: 'tree2' },
    { head: 'c2', tree: 'tree3' },
    { head: 'c2', tree: 'tree4' },
    { head: 'c3', tree: 'tree4' },
  ];
  let index = 0;
  const probe = async () => ({ ...states[index++], refs: [] });
  const guard = guardWith(states.map((_, at) => idleTurn(`msg_${at}`)), { probe });

  for (let turn = 0; turn < states.length; turn += 1) {
    assert.deepEqual(await guard.review(input()), { note: '' });
  }
});

test('every continuation names the newest checkpoints, even with no loop', async () => {
  const refs = ['refs/mittrcraft/goal/ses_1/2', 'refs/mittrcraft/goal/ses_1/1'];
  const probe = async (directory, sessionId) => {
    assert.equal(directory, '/repo');
    assert.equal(sessionId, SESSION);
    return { head: 'c1', tree: 'tree1', refs };
  };
  const guard = guardWith([healthyTurn('msg_a'), loopingTurn('msg_b')], { probe });

  const calm = await guard.review(input());
  const warned = await guard.review(input());

  assert.match(calm.note, /refs\/mittrcraft\/goal\/ses_1\/2, refs\/mittrcraft\/goal\/ses_1\/1/);
  assert.match(warned.note, /4 times[\s\S]*git stash apply/);
});

test('a failed turn read or checkpoint judges nothing and keeps the goal going', async () => {
  const warnings = [];
  const logger = { warn: (...args) => warnings.push(args.join(' ')) };
  const guard = createGoalGuard({
    readTurn: async () => { throw new Error('message list failed with 500'); },
    probe: async () => { throw new Error('git broke'); },
    logger,
  });

  assert.deepEqual(await guard.review(input()), { note: '' });
  assert.equal(warnings.length, 2);
});

test('a session without a directory gets no checkpoint', async () => {
  let probed = false;
  const guard = guardWith([healthyTurn('msg_a')], { probe: async () => { probed = true; return null; } });

  await guard.review(input({ directory: '' }));

  assert.equal(probed, false);
});

test('the block reason stays within what goal metadata keeps', async () => {
  const records = [];
  for (let index = 0; index < 30; index += 1) records.push(step(noopEdit('a-very-long-path/that/keeps/going/and/going/turn.service.ts', `same text ${index % 2}`), { start: 't0', end: 't0' }));
  const guard = guardWith([{ key: 'msg_a', records }, { key: 'msg_b', records }]);

  await guard.review(input());
  const { block } = await guard.review(input());

  assert.ok(block.startsWith('looping: same edit of a-very-long-path'));
  assert.ok(block.length <= 200);
});

test('a commit made while the turn could not be read still counts as progress on the next turn', async () => {
  const heads = ['c1', 'c1', 'c2', 'c2'];
  let at = 0;
  const probe = async () => ({ head: heads[at++], tree: 'tree1', refs: [] });
  const turns = [idleTurn('msg_0'), idleTurn('msg_1'), null, idleTurn('msg_3')];
  let index = 0;
  const readTurn = async () => {
    const turn = turns[index++];
    if (!turn) throw new Error('message list failed with 500');
    return turn;
  };
  const guard = createGoalGuard({ readTurn, probe, logger: silent });

  await guard.review(input());
  await guard.review(input());
  await guard.review(input());

  assert.deepEqual(await guard.review(input()), { note: '' });
});

const stoppedTurn = (key) => ({ key, records: [step(read('jest.config.ts')), step(say('I had to stop at G17R: the jest config cannot load. I made no commits.\nDone: nothing'))] });

test('a turn whose report says the agent stopped settles the goal as blocked with that sentence', async () => {
  const guard = guardWith([stoppedTurn('msg_a')]);

  assert.deepEqual(await guard.review(input()), { block: 'agent stopped: I had to stop at G17R: the jest config cannot load.' });
});

test('a resumed goal is not blocked again by the report that stopped it', async () => {
  const guard = guardWith([stoppedTurn('msg_a')]);

  const answer = await guard.review(input({ resumed: true }));
  assert.equal(answer.block, undefined);
});

const CROSSED_QUESTION = 'should I make A7 in the current checkout, or create an isolated worktree?';
const crossingsOnce = (crossings, { onCall = 1 } = {}) => {
  const asked = [];
  return {
    asked,
    take: (sessionId) => {
      asked.push(sessionId);
      return asked.length === onCall ? crossings : [];
    },
  };
};

test('a turn that took in another session\'s text goes on with a correction instead of stopping on it', async () => {
  const crossings = crossingsOnce([{ sessionId: SESSION, from: 'ses_other', text: CROSSED_QUESTION }]);
  const guard = guardWith([stoppedTurn('msg_a'), stoppedTurn('msg_a'), stoppedTurn('msg_b')], { takeCrossings: crossings.take });

  const answer = await guard.review(input());
  assert.equal(answer.block, undefined);
  assert.equal(answer.crossed, true);
  assert.match(answer.note, /came from another chat/);
  assert.ok(answer.note.includes(CROSSED_QUESTION));
  assert.match(answer.note, /keep working on your own objective/);
  assert.deepEqual(crossings.asked, [SESSION]);

  assert.deepEqual(await guard.review(input()), answer);
  assert.deepEqual(await guard.review(input()), { block: 'agent stopped: I had to stop at G17R: the jest config cannot load.' });
});

test('a looping turn that took in another session\'s text is corrected, not blocked', async () => {
  const crossings = crossingsOnce([{ sessionId: SESSION, from: 'ses_other', text: CROSSED_QUESTION }], { onCall: 2 });
  const guard = guardWith([loopingTurn('msg_a'), loopingTurn('msg_b')], { takeCrossings: crossings.take });

  await guard.review(input());
  const answer = await guard.review(input());
  assert.equal(answer.block, undefined);
  assert.equal(answer.crossed, true);
});

const MINUTE = 60_000;
const watchedGuard = ({ turns = [idleTurn('msg_a')], working = true, minutes = 30, folder = () => 'tree-1' } = {}) => {
  let clock = 0;
  let index = 0;
  const notices = [];
  const guard = createGoalGuard({
    readTurn: async () => ({ opener: '', ...turns[Math.min(index++, turns.length - 1)] }),
    probe: async () => null,
    sweep: async () => {},
    remove: async () => {},
    logger: silent,
    now: () => clock,
    stallMinutes: async () => minutes,
    notify: async (notice) => { notices.push(notice); },
    isWorking: async () => working,
    worktreeState: async () => folder(clock),
    watchEveryMs: 0,
  });
  return { guard, notices, at: (minute) => { clock = minute * MINUTE; } };
};

test('a goal with no new change, commit or passing test for the set minutes notifies the person once while it works', async () => {
  const { guard, notices, at } = watchedGuard();
  await guard.review(input());

  at(29);
  await guard.watch();
  assert.equal(notices.length, 0);

  at(31);
  await guard.watch();
  assert.equal(notices.length, 1);
  assert.equal(notices[0].sessionId, SESSION);
  assert.equal(notices[0].directory, '/repo');
  assert.match(notices[0].title, /stuck/i);
  assert.match(notices[0].body, /30 minutes/);

  at(50);
  await guard.watch();
  assert.equal(notices.length, 1);
});

test('a change in the folder starts the clock again, and a later stall notifies again', async () => {
  const { guard, notices, at } = watchedGuard({ folder: (clock) => (clock < 20 * MINUTE ? 'tree-1' : 'tree-2') });
  await guard.review(input());
  at(5);
  await guard.watch();

  at(31);
  await guard.watch();
  assert.equal(notices.length, 0);

  at(60);
  await guard.watch();
  assert.equal(notices.length, 0);

  at(62);
  await guard.watch();
  assert.equal(notices.length, 1);
});

test('a passing test in a turn counts as progress', async () => {
  const testTurn = { key: 'msg_b', records: [step(shell('npx jest lead.spec.ts', 'Tests: 3 passed, 3 total', 0))] };
  const { guard, notices, at } = watchedGuard({ turns: [idleTurn('msg_a'), testTurn] });
  await guard.review(input());
  at(25);
  await guard.review(input());

  at(40);
  await guard.watch();
  assert.equal(notices.length, 0);
});

test('a stall found when a turn ends notifies too', async () => {
  const { guard, notices, at } = watchedGuard({ turns: [idleTurn('msg_a'), idleTurn('msg_b')] });
  await guard.review(input());
  at(31);
  await guard.review(input());

  assert.equal(notices.length, 1);
});

test('an idle session, a setting of 0 and an ended goal send no notice', async () => {
  for (const options of [{ working: false }, { minutes: 0 }]) {
    const { guard, notices, at } = watchedGuard(options);
    await guard.review(input());
    at(90);
    await guard.watch();
    assert.equal(notices.length, 0);
  }

  const { guard, notices, at } = watchedGuard();
  await guard.review(input());
  await guard.ended({ sessionId: SESSION, directory: '/repo', reason: 'complete' });
  at(90);
  await guard.watch();
  assert.equal(notices.length, 0);
});
