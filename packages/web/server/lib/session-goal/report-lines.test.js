import { describe, expect, it } from 'vitest';

import { needsFromUser } from './report-lines.js';

describe('what a goal report needs from the user', () => {
  it('reads the report line, plain or in bold', () => {
    expect(needsFromUser('Done: M1.\nNeeds from the user: the staging API key')).toBe('needs from you: the staging API key');
    expect(needsFromUser('**Needs from the user:** approve the migration')).toBe('needs from you: approve the migration');
  });

  it('reads nothing when the report needs nothing or has no such line', () => {
    expect(needsFromUser('Needs from the user: nothing')).toBeNull();
    expect(needsFromUser('Needs from the user: None.')).toBeNull();
    expect(needsFromUser('Done: all of it.')).toBeNull();
  });
});
