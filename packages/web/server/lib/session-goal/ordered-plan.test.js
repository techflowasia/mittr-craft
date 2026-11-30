import { describe, expect, it } from 'vitest';

import { orderedPlanBlock, orderedSteps } from './ordered-plan.js';

describe('ordered plan in a goal objective', () => {
  it('reads a numbered list in its stated order', () => {
    const objective = 'Finish the office work.\n\n1. Fix the M1 blocker\n2. Run the gates\n3. Commit\n\nKeep the branch.';
    expect(orderedSteps(objective)).toEqual(['Fix the M1 blocker', 'Run the gates', 'Commit']);
  });

  it('reads labelled steps and task-list lines, keeping the labels', () => {
    const objective = [
      'Lane M, in this order:',
      '- [ ] M1 Split the UI-free tool logic',
      '  out of the desktop crate.',
      '- [x] M2 WASM runtime and tests',
      '- [ ] M3 Reproducible web builds',
      'Then report.',
    ].join('\n');
    expect(orderedSteps(objective)).toEqual(['M1 Split the UI-free tool logic', 'M2 WASM runtime and tests', 'M3 Reproducible web builds']);
  });

  it('takes the first list only, and ignores steers appended later', () => {
    const objective = '1. First\n2. Second\n\nNotes:\n1. not a step\n2. also not\n\nSteers sent while this goal ran, oldest first. They add to the objective above and do not replace it:\nSteer 1 (2026-11-26 08:37 UTC): do 2 first';
    expect(orderedSteps(objective)).toEqual(['First', 'Second']);
  });

  it('finds no plan in prose or in a single item', () => {
    expect(orderedSteps('Fix the login bug and add a test.')).toEqual([]);
    expect(orderedSteps('1. Only one step')).toEqual([]);
  });

  it('writes a block that names the order and the rule for the next step', () => {
    const block = orderedPlanBlock('1. Fix the blocker\n2. Run step 33 gates');
    expect(block).toContain('1. Fix the blocker\n2. Run step 33 gates');
    expect(block).toMatch(/first one in this list that is not yet done and verified/);
    expect(block).toMatch(/not the first unticked line of a task file/);
    expect(orderedPlanBlock('No list here.')).toBe('');
  });

  it('keeps a long list and long lines within bounds', () => {
    const objective = Array.from({ length: 60 }, (_, index) => `${index + 1}. ${'step '.repeat(80)}`).join('\n');
    const steps = orderedSteps(objective);
    expect(steps).toHaveLength(40);
    expect(steps.every((step) => step.length <= 200)).toBe(true);
  });
});
