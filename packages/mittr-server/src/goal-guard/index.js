import { checkpointLine, recordCheckpoint, removeCheckpoints, sweepCheckpoints, worktreeState as readWorktreeState } from './checkpoints.js';
import { loopSigns, summarizeTurn } from './loop-signs.js';
import { deferralStatement, stopStatement } from './stop-report.js';
import { createTurnReader } from './turn-reader.js';

const REASON_CHARS = 200;
const QUOTE_CHARS = 300;
const TRACKED_SESSIONS = 200;
const DEFAULT_STALL_MINUTES = 30;
const WATCH_EVERY_MS = 60_000;
const MINUTE_MS = 60_000;

const stallWarningFor = (sign) => [
  `Progress check: your work ${sign.detail}.`,
  'If you are waiting on something outside this folder, such as CI, a review or a service, say so in your report. Otherwise change your approach, or stop and report plainly what blocks you.',
].join(' ');

const warningFor = (signs) => (signs.every((sign) => sign.kind === 'stalled') ? stallWarningFor(signs[0]) : [
  `Loop check: your last run repeated itself. It ${signs.map((sign) => sign.detail).join('; it ')}.`,
  'Do not repeat those steps. Change your approach, or if you cannot make progress, stop and report plainly what blocks you.',
].join(' '));

const blockReasonFor = (signs) => `looping: ${signs.map((sign) => sign.reason).join(', ')}`.slice(0, REASON_CHARS);

const correctionFor = (crossings) => [
  `Some text in your earlier answers came from another chat that runs at the same time, not from you or the person: ${crossings.slice(0, 2).map((crossing) => `"${crossing.text.slice(0, QUOTE_CHARS)}"`).join(' and ')}.`,
  'It is not part of your task, and nobody asked it of you. Ignore it, and any question, choice or plan that came from it, and keep working on your own objective.',
].join(' ');

const errorText = (error) => (error instanceof Error ? error.message : String(error));

export const createGoalGuard = ({
  opencode,
  logger,
  readTurn = createTurnReader({ opencode }),
  probe = (directory, sessionId) => recordCheckpoint({ directory, sessionId }),
  sweep = (directory) => sweepCheckpoints({ directory }),
  remove = (directory, sessionId) => removeCheckpoints({ directory, sessionId }),
  stallMinutes = async () => DEFAULT_STALL_MINUTES,
  notify = async () => {},
  isWorking = async () => null,
  worktreeState = async () => null,
  trackedChanges = (directory) => readWorktreeState({ directory, trackedOnly: true }),
  requireCleanWorktree = () => process.env.MITTRCRAFT_GOAL_REQUIRE_CLEAN_WORKTREE !== '0',
  takeCrossings = () => [],
  now = Date.now,
  watchEveryMs = WATCH_EVERY_MS,
}) => {
  const sessions = new Map();
  const sweptFolders = new Set();

  const progressed = (state) => {
    state.lastProgressAt = now();
    state.stallNotified = false;
  };

  const checkStall = async (sessionId, state) => {
    if (state.stallNotified) return;
    const minutes = await stallMinutes().catch(() => DEFAULT_STALL_MINUTES);
    if (!(minutes > 0) || now() - state.lastProgressAt < minutes * MINUTE_MS) return;
    state.stallNotified = true;
    const where = state.directory || 'this session';
    logger.warn(`[mittr] goal of ${sessionId} has made no new change, commit or passing test for ${minutes} minutes`);
    await notify({
      sessionId,
      directory: state.directory,
      title: 'Goal may be stuck',
      body: `No new change, commit or passing test for ${minutes} minutes in ${where}.`,
    }).catch((error) => logger.warn(`[mittr] could not send the stuck-goal notice for ${sessionId}:`, errorText(error)));
  };

  let watching = false;
  const watch = async () => {
    if (watching) return;
    watching = true;
    try {
      for (const [sessionId, state] of [...sessions]) {
        if (!state.directory || await isWorking(sessionId, state.directory).catch(() => null) !== true) continue;
        const folder = await worktreeState(state.directory).catch(() => null);
        if (folder !== null && state.worktree !== null && folder !== state.worktree) progressed(state);
        if (folder !== null) state.worktree = folder;
        await checkStall(sessionId, state);
      }
    } finally {
      watching = false;
    }
  };

  const watcher = watchEveryMs > 0 ? setInterval(() => { void watch(); }, watchEveryMs) : null;
  watcher?.unref?.();

  const sweepOnce = async (directory) => {
    if (sweptFolders.has(directory)) return;
    sweptFolders.add(directory);
    await sweep(directory).catch((error) => logger.warn(`[mittr] goal checkpoint sweep failed in ${directory}:`, errorText(error)));
  };

  const stateFor = (sessionId, goalId) => {
    const known = sessions.get(sessionId);
    const state = known?.goalId === goalId
      ? known
      : { goalId, directory: '', turnKey: null, answer: null, warning: '', stalledTurns: 0, head: null, tree: null, lastProgressAt: now(), stallNotified: false, worktree: null, deferrals: 0, commitReminders: 0, completing: false };
    sessions.delete(sessionId);
    sessions.set(sessionId, state);
    if (sessions.size > TRACKED_SESSIONS) sessions.delete(sessions.keys().next().value);
    return state;
  };

  const review = async ({ sessionId, directory, goalId, resumed, completing = false }) => {
    const state = stateFor(sessionId, goalId);
    const turn = await readTurn(sessionId).catch((error) => {
      logger.warn(`[mittr] goal loop check could not read the turn of ${sessionId}:`, errorText(error));
      return null;
    });
    if (!resumed && turn && turn.key === state.turnKey && state.completing === completing && state.answer) return state.answer;

    if (directory) {
      state.directory = directory;
      await sweepOnce(directory);
    }
    const saved = directory
      ? await probe(directory, sessionId).catch((error) => {
        logger.warn(`[mittr] goal checkpoint failed in ${directory}:`, errorText(error));
        return null;
      })
      : null;
    const summary = turn ? summarizeTurn(turn.records) : null;
    const committed = Boolean(saved?.head && state.head && saved.head !== state.head);
    const treeChanged = Boolean(saved?.tree && state.tree && saved.tree !== state.tree);
    if (saved && (turn || resumed)) {
      state.head = saved.head;
      state.tree = saved.tree;
    }

    if (resumed || committed || treeChanged || summary?.changedFiles || summary?.passedTests > 0) progressed(state);

    let warning = '';
    let answer = null;
    const stopped = turn ? stopStatement(turn.records) : null;
    const deferred = turn ? deferralStatement(turn.records) : null;
    const crossings = (() => {
      try {
        return takeCrossings(sessionId) ?? [];
      } catch (error) {
        logger.warn(`[mittr] goal guard could not read the crossed answers of ${sessionId}:`, errorText(error));
        return [];
      }
    })();
    if (crossings.length > 0) {
      logger.warn(`[mittr] goal of ${sessionId} took in text from ${crossings.map((crossing) => crossing.from).join(', ')}; going on with a correction`);
      answer = { crossed: true, note: [correctionFor(crossings), checkpointLine(saved?.refs ?? [], saved?.newFiles)].filter(Boolean).join('\n\n') };
    } else if (completing && directory && await requireCleanWorktree() && await trackedChanges(directory).catch(() => null) === true) {
      answer = state.commitReminders++ < 2
        ? { continue: true, note: 'Commit or revert the tracked changes before finishing. Do not discard changes you did not make.' }
        : { block: 'uncommitted changes' };
    } else if (resumed) {
      state.warning = '';
      state.stalledTurns = 0;
    } else if (deferred) {
      if (state.deferrals++ < 3) answer = { continue: true, note: `Continue now: ${deferred}` };
      else {
        answer = { block: `deferred work: ${deferred}`.slice(0, REASON_CHARS) };
        await notify({ sessionId, directory, title: 'Goal blocked on deferred work', body: answer.block })
          .catch((error) => logger.warn(`[mittr] could not send the deferred-goal notice for ${sessionId}:`, errorText(error)));
      }
    } else if (stopped) {
      answer = { block: `agent stopped: ${stopped}`.slice(0, REASON_CHARS) };
    } else if (summary) {
      state.stalledTurns = summary.changedFiles || committed || treeChanged ? 0 : state.stalledTurns + 1;
      const signs = loopSigns(summary, { stalledTurns: state.stalledTurns });
      const warned = Boolean(state.warning) && String(turn.opener ?? '').includes(state.warning);
      if (warned && signs.some((sign) => sign.kind !== 'stalled')) answer = { block: blockReasonFor(signs) };
      else if (signs.length > 0) warning = warningFor(signs);
      state.warning = warning;
    }
    answer ??= { note: [warning, checkpointLine(saved?.refs ?? [], saved?.newFiles)].filter(Boolean).join('\n\n') };
    if (turn) {
      state.turnKey = turn.key;
      state.completing = completing;
      state.answer = answer;
    }
    if (!answer.block) await checkStall(sessionId, state);
    return answer;
  };

  const ended = async ({ sessionId, directory, reason }) => {
    const folder = sessions.get(sessionId)?.directory || directory;
    sessions.delete(sessionId);
    if (!folder || (reason !== 'complete' && reason !== 'cleared')) return;
    await remove(folder, sessionId).catch((error) => logger.warn(`[mittr] could not remove the goal checkpoints of ${sessionId}:`, errorText(error)));
  };

  const dispose = () => {
    if (watcher) clearInterval(watcher);
  };

  return { review, ended, watch, dispose };
};
