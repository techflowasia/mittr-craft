import { z } from 'zod';

import { GOAL_OBJECTIVE_CHAR_LIMIT } from './objectives.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';

export const STEER_HEADING = 'Steers sent while this goal ran, oldest first. They add to the objective above and do not replace it:';

const STEER_LINE = /^Steer \d+ \(/;
const STEERS_LIMIT = 2_000;
const STEERABLE = new Set(['active', 'paused', 'blocked', 'budgetLimited']);

const GoalSchema = z.looseObject({
  status: z.string(),
  objective: z.string().optional(),
  objectiveFile: z.boolean().optional(),
});
const MetadataSchema = z.looseObject({ openchamber: z.looseObject({ goal: GoalSchema }) });

const stamp = (at: Date) => `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

const splitSteers = (objective: string) => {
  const at = objective.indexOf(`\n\n${STEER_HEADING}\n`);
  if (at < 0) return { original: objective, steers: [] };
  const steers = objective.slice(at + STEER_HEADING.length + 3).split('\n').filter((line) => STEER_LINE.test(line));
  return { original: objective.slice(0, at), steers };
};

const steerNumber = (line: string) => Number(/^Steer (\d+) \(/.exec(line)?.[1] ?? 0);

export const withSteer = (objective: string, steer: string, at: Date) => {
  const { original, steers } = splitSteers(objective.trim());
  const next = (steers.length > 0 ? steerNumber(steers[steers.length - 1] ?? '') : 0) + 1;
  const line = `Steer ${next} (${stamp(at)}): ${steer.trim().replace(/\s*\n\s*/g, ' ')}`.slice(0, STEERS_LIMIT);
  const kept = [...steers, line];
  while (kept.length > 1 && kept.join('\n').length > STEERS_LIMIT) kept.shift();
  const block = `\n\n${STEER_HEADING}\n${kept.join('\n')}`;
  const room = GOAL_OBJECTIVE_CHAR_LIMIT - block.length;
  const head = original.length <= room ? original : `${original.slice(0, room - 1)}…`;
  return `${head}${block}`;
};

export const objectiveToSteer = async (
  metadata: SessionMetadata | undefined,
  readObjective: (sessionId: string) => Promise<string | null>,
  sessionId: string,
) => {
  const parsed = MetadataSchema.safeParse(metadata);
  if (!parsed.success) return null;
  const goal = parsed.data.openchamber.goal;
  if (!STEERABLE.has(goal.status)) return null;
  const fromFile = goal.objectiveFile ? await readObjective(sessionId) : null;
  const objective = (fromFile || goal.objective || '').trim();
  return objective || null;
};
