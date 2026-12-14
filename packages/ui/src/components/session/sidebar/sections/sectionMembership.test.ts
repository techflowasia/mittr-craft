import { describe, expect, test } from 'bun:test';
import { EMPTY_SIDEBAR_SECTION_FILTER, type CustomSidebarSection, type SidebarWorkFacts } from '@/lib/sidebarSections';
import type { SidebarWorkRef } from '../works/sidebarWorks';
import { resolveSidebarSectionMembership, resolveVisibleSidebarSections, type VisibleSidebarSection } from './sectionMembership';
import { buildSidebarSessionProjection } from '../list/sessionCollection';
import { buildSidebarWorkIndex, orderSidebarWorks } from '../works/sidebarWorks';
import { buildSidebarWorkFacts, EMPTY_SIDEBAR_LIVE_FACTS } from './workFacts';
import { replaceGlobalSessionStatusById, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import type { Session } from '@/lib/opencode/model';

const ref = (id: string, projectId = 'p1'): SidebarWorkRef => ({ kind: 'session', key: `session:${id}`, projectId, rootSessionId: id });

const facts = (overrides: Partial<SidebarWorkFacts> = {}): SidebarWorkFacts => ({
  kind: 'session', projectId: 'p1', folderId: null, pin: null, inWork: false, done: false, running: false, needsAnswer: false,
  unread: false, failed: false, looksDone: false, hasPr: false, hasIssue: false, hasTrackerItem: false, hasPlan: false, hasGoal: false, lastActivityAt: 0, texts: [], scheduled: false, ...overrides,
});

const section = (id: string, overrides: Partial<CustomSidebarSection> = {}): CustomSidebarSection => ({
  kind: 'custom', id, name: id, grouping: 'time', filter: EMPTY_SIDEBAR_SECTION_FILTER, claims: false, hideWhenEmpty: true, ...overrides,
});

const custom = (definition: CustomSidebarSection): VisibleSidebarSection => ({ kind: 'custom', section: definition, preview: false });

describe('resolveSidebarSectionMembership', () => {
  test('Working now includes busy and retrying CLI work outside loaded project trees, then removes idle work', () => {
    const cli = { id: 'cli', directory: '/Users/techflow/Documents/mittr-craft-lanes/companion-2', projectID: 'git-project', title: 'CLI work', time: { created: 1, updated: 1 } } as Session;
    const previous = useGlobalSessionStatusStore.getState();
    try {
      for (const status of [{ type: 'busy' as const }, { type: 'retry' as const, attempt: 1, message: 'Retry', next: 100 }, { type: 'idle' as const }]) {
        replaceGlobalSessionStatusById(new Map([[cli.id, { directory: cli.directory, status }]]));
        const activeIds = useGlobalSessionStatusStore.getState().activeSessionIds;
        const projection = buildSidebarSessionProjection({ globalActiveSessions: [cli], liveSessions: [], knownDirectories: new Set(['/Users/techflow/Documents/mittr-craft']), isVSCode: false, activeSessionIds: activeIds, pinnedSessionIds: new Set(), sessionOrderRanks: new Map() });
        const all = orderSidebarWorks(projection.orderedSessions, buildSidebarWorkIndex([]), () => true, undefined, undefined, activeIds);
        const result = resolveSidebarSectionMembership({ sections: [custom(section('mittr-working-now', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } }))], pinned: [], work: [], all, projectIds: new Set(['project']), factsOf: ref => buildSidebarWorkFacts(ref, { sessionById: projection.sessionById, childrenMap: projection.childrenMap, runKeyBySessionId: new Map(), live: { ...EMPTY_SIDEBAR_LIVE_FACTS, activeIds }, planSessionIds: new Set(), folderByMember: new Map() }), now: 1000 });
        expect(result.custom.get('mittr-working-now')?.map(ref => ref.key)).toEqual(status.type === 'idle' ? [] : ['session:cli']);
      }
    } finally { useGlobalSessionStatusStore.setState(previous); }
  });
  const running = new Set(['a', 'b']);
  const factsOf = (work: SidebarWorkRef): SidebarWorkFacts => facts({
    running: work.kind === 'session' && running.has(work.rootSessionId),
    projectId: work.projectId,
  });
  const resolve = (sections: VisibleSidebarSection[], pinned: SidebarWorkRef[] = [], work: SidebarWorkRef[] = []) => resolveSidebarSectionMembership({
    sections, pinned, work, all: [ref('a'), ref('b'), ref('c', 'p2')], projectIds: new Set(['p1', 'p2']), factsOf, now: 1_000,
  });

  test('a section that takes its works out of their projects still leaves them to the other sections', () => {
    const result = resolve([
      custom(section('first', { claims: true, filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } })),
      custom(section('second', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } })),
    ]);
    expect(result.custom.get('first')?.map((work) => work.key)).toEqual(['session:a', 'session:b']);
    expect(result.custom.get('second')?.map((work) => work.key)).toEqual(['session:a', 'session:b']);
    expect([...result.claimedKeys]).toEqual(['session:a', 'session:b']);
  });

  test('a section that asks for nothing lists nothing', () => {
    const result = resolve([custom(section('blank', { claims: true }))]);
    expect(result.custom.get('blank')).toEqual([]);
    expect(result.claimedKeys.size).toBe(0);
  });

  test('a section that does not claim lets its works through and only lists them', () => {
    const result = resolve([
      custom(section('first', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } })),
      custom(section('second', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, states: ['running'] } })),
    ]);
    expect(result.custom.get('second')?.length).toBe(2);
    expect(result.claimedKeys.size).toBe(0);
  });

  test('Pinned that leaves its works in place lists them in their projects too', () => {
    const result = resolve([{ kind: 'pinned', claims: false }, { kind: 'work', claims: true }], [ref('a')], [ref('b')]);
    expect(result.pinned.map((work) => work.key)).toEqual(['session:a']);
    expect(result.work.map((work) => work.key)).toEqual(['session:b']);
    expect([...result.claimedKeys]).toEqual(['session:b']);
  });

  test('a group of projects takes its projects from Projects only', () => {
    const result = resolve([
      custom(section('clients', { grouping: 'project', claims: true, filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, projectIds: ['p2', 'gone'] } })),
      custom(section('all', { filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, activity: 'any', projectIds: ['p1', 'p2'] } })),
    ]);
    expect(result.projectGroups.get('clients')).toEqual(['p2']);
    expect([...result.claimedProjectIds]).toEqual(['p2']);
    expect(result.custom.get('all')?.map((work) => work.key)).toEqual(['session:a', 'session:b', 'session:c']);
  });
});

describe('resolveVisibleSidebarSections', () => {
  const show = { chats: true, pinned: false, work: true };
  test('never displays the legacy work section even when enabled in saved settings', () => {
    const visible = resolveVisibleSidebarSections({
      sections: [{ kind: 'builtin', id: 'work' }, { kind: 'builtin', id: 'projects' }],
      hiddenSections: [], draft: null, draftIsNew: false, show,
      keepWorkInPlace: false, keepPinnedInPlace: false, customSections: true, pages: false,
    });
    expect(visible).toEqual([{ kind: 'projects' }]);
  });
  test('follows the saved order and the show toggles, and puts a new draft under Pinned', () => {
    const draft = section('draft');
    const visible = resolveVisibleSidebarSections({
      sections: [{ kind: 'builtin', id: 'chats' }, { kind: 'builtin', id: 'pinned' }, section('hidden'), { kind: 'builtin', id: 'work' }, { kind: 'builtin', id: 'projects' }],
      hiddenSections: ['hidden'],
      draft,
      draftIsNew: true,
      show: { ...show, pinned: true },
      keepWorkInPlace: true,
      keepPinnedInPlace: false,
      customSections: true,
      pages: true,
    });
    expect(visible).toEqual([
      { kind: 'chats' },
      { kind: 'pinned', claims: true },
      { kind: 'custom', section: draft, preview: true },
      { kind: 'projects' },
    ]);
  });

  test('VS Code shows no section of the user\'s own', () => {
    const visible = resolveVisibleSidebarSections({
      sections: [section('mine'), { kind: 'builtin', id: 'projects' }],
      hiddenSections: [], draft: null, draftIsNew: false, show, keepWorkInPlace: false, keepPinnedInPlace: true, customSections: false, pages: false,
    });
    expect(visible).toEqual([{ kind: 'projects' }]);
  });

  test('Pages shows where the sidebar lists pages, unless hidden', () => {
    const sections = [{ kind: 'builtin', id: 'pages' }, { kind: 'builtin', id: 'projects' }] as const;
    const base = { draft: null, draftIsNew: false, show, keepWorkInPlace: false, keepPinnedInPlace: true, customSections: true };
    expect(resolveVisibleSidebarSections({ ...base, sections, hiddenSections: [], pages: true })).toEqual([{ kind: 'pages' }, { kind: 'projects' }]);
    expect(resolveVisibleSidebarSections({ ...base, sections, hiddenSections: ['pages'], pages: true })).toEqual([{ kind: 'projects' }]);
    expect(resolveVisibleSidebarSections({ ...base, sections, hiddenSections: [], pages: false })).toEqual([{ kind: 'projects' }]);
  });
});
