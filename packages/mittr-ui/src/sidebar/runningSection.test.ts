import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createSidebarSectionFromTemplate, sidebarSectionsSchema, type SidebarWorkFacts } from '../../../ui/src/lib/sidebarSections';
import { resolveSidebarSectionMembership } from '../../../ui/src/components/session/sidebar/sections/sectionMembership';

test('the seeded section survives normalization first and uses the running template without claiming project chats', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'running-section-ui-'));
  try {
    const settingsModule = new URL('../../../mittr-server/src/settings.js', import.meta.url).href;
    execFileSync(process.execPath, ['--input-type=module', '-e', `import { seedRunningSectionOnce } from ${JSON.stringify(settingsModule)}; await seedRunningSectionOnce({ dataDir: ${JSON.stringify(dataDir)} });`]);
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
    const sections = sidebarSectionsSchema.parse(saved.sidebarSections);
    const first = sections[0];
    expect(first?.kind).toBe('custom');
    if (first?.kind !== 'custom') throw new Error('The running section was not first');
    const { id: _id, ...definition } = first;
    const { id: _templateId, ...template } = createSidebarSectionFromTemplate('running', 'Working now');
    expect(definition).toEqual(template);
    const ref = { kind: 'session' as const, key: 'session:one', rootSessionId: 'one', projectId: 'project' };
    const facts: SidebarWorkFacts = {
      kind: 'session', scheduled: false, projectId: 'project', folderId: null, pin: null,
      inWork: false, done: false, running: true, needsAnswer: false, unread: false, failed: false,
      looksDone: false, hasPr: false, hasIssue: false, hasTrackerItem: false, hasPlan: false, hasGoal: false,
      lastActivityAt: 0, texts: [],
    };
    const membership = () => resolveSidebarSectionMembership({
      sections: [{ kind: 'custom', section: first, preview: false }, { kind: 'projects' }],
      pinned: [], work: [], all: [ref], projectIds: new Set(['project']), factsOf: () => facts, now: 1,
    });
    expect(membership().custom.get(first.id)).toEqual([ref]);
    expect(membership().claimedKeys.has(ref.key)).toBe(false);
    facts.running = false;
    expect(membership().custom.get(first.id)).toEqual([]);
    expect(first.hideWhenEmpty).toBe(true);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
