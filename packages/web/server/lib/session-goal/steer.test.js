import { describe, expect, it } from 'vitest';

import { GOAL_OBJECTIVE_CHAR_LIMIT } from './objectives.js';
import { STEER_HEADING, objectiveToSteer, withSteer } from './steer.js';

const AT = new Date('2026-11-26T08:37:00Z');
const LATER = new Date('2026-11-26T09:05:00Z');

describe('goal steers', () => {
  it('keeps the original objective and appends the steer under it', () => {
    const text = withSteer('Lane M: do M1, then M2, then M3.', 'Stop M3 and fix the M1 test first.', AT);
    expect(text.startsWith('Lane M: do M1, then M2, then M3.')).toBe(true);
    expect(text).toContain(STEER_HEADING);
    expect(text).toContain('Steer 1 (2026-11-26 08:37 UTC): Stop M3 and fix the M1 test first.');
  });

  it('numbers later steers after the earlier ones and keeps them all', () => {
    const once = withSteer('Lane M: do M1, then M2.', 'Fix the M1 test first.', AT);
    const twice = withSteer(once, 'Then do M2.', LATER);
    expect(twice.startsWith('Lane M: do M1, then M2.')).toBe(true);
    expect(twice.split(STEER_HEADING)).toHaveLength(2);
    expect(twice).toContain('Steer 1 (2026-11-26 08:37 UTC): Fix the M1 test first.');
    expect(twice).toContain('Steer 2 (2026-11-26 09:05 UTC): Then do M2.');
  });

  it('stays within the objective limit by dropping the oldest steers, never the original', () => {
    let text = 'Original objective that must survive.';
    for (let index = 0; index < 40; index += 1) text = withSteer(text, `Steer number ${index} ${'x'.repeat(200)}`, AT);
    expect(text.length).toBeLessThanOrEqual(GOAL_OBJECTIVE_CHAR_LIMIT);
    expect(text.startsWith('Original objective that must survive.')).toBe(true);
    expect(text).toContain('Steer 40 (');
    expect(text).not.toContain('Steer 1 (');
  });

  it('cuts the end of a very long original to make room for the newest steer', () => {
    const original = `Start of the original. ${'y'.repeat(GOAL_OBJECTIVE_CHAR_LIMIT)}`;
    const text = withSteer(original, 'Newest steer.', AT);
    expect(text.length).toBeLessThanOrEqual(GOAL_OBJECTIVE_CHAR_LIMIT);
    expect(text.startsWith('Start of the original.')).toBe(true);
    expect(text).toContain('Steer 1 (2026-11-26 08:37 UTC): Newest steer.');
  });
});

describe('which goal a send steers', () => {
  const goal = (fields) => ({ openchamber: { goal: { id: 'goal_1', objective: '', objectiveFile: true, ...fields } } });

  it.each(['active', 'paused', 'blocked', 'budgetLimited'])('steers a %s goal, reading its objective file first', async (status) => {
    const objective = await objectiveToSteer(goal({ status }), async () => 'From the file', 'ses_a');
    expect(objective).toBe('From the file');
  });

  it('falls back to the inline objective when the file is gone', async () => {
    expect(await objectiveToSteer(goal({ status: 'active', objective: 'Inline text' }), async () => null, 'ses_a')).toBe('Inline text');
  });

  it('starts a new goal over a completed goal, a missing goal or one with no objective left', async () => {
    expect(await objectiveToSteer(goal({ status: 'complete' }), async () => 'From the file', 'ses_a')).toBeNull();
    expect(await objectiveToSteer({}, async () => 'From the file', 'ses_a')).toBeNull();
    expect(await objectiveToSteer(goal({ status: 'active' }), async () => null, 'ses_a')).toBeNull();
  });
});
