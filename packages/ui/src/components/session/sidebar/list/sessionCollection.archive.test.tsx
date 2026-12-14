import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import type { Session } from '@/lib/opencode/model';
import { opencodeClient } from '@/lib/opencode/client';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionWarmingStore } from '@/stores/useSessionWarmingStore';
import { resetSessionOrdering } from '@/sync/session-ordering';
import { applyGlobalSessionStatusEvent, replaceGlobalSessionStatusById, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { SyncProvider, useDirectoryStore } from '@/sync/sync-context';
import { installHookTestDom } from '../test-utils/testDom';
import { useSessionProjectCollection } from './sessionCollection';
import { useSidebarLiveFacts } from '../sections/useSidebarLiveFacts';
import { buildSidebarWorkFacts } from '../sections/workFacts';
import { buildSidebarWorkIndex, orderSidebarWorks } from '../works/sidebarWorks';

const CURRENT_DIRECTORY = '/workspace';
const DIRECTORY = '/project';
const KNOWN_DIRECTORIES = new Set([DIRECTORY]);
const ARCHIVED_ID = 'ses_archived';
const ACTIVE_ID = 'ses_active';
const UNKNOWN_ID = 'ses_unknown';

const createSdk = () => OpenCode.make({
  baseUrl: 'https://sync.test',
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith('/event')) {
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    }
    const body = path.endsWith('/location')
      ? { directory: CURRENT_DIRECTORY, project: { id: 'project', directory: CURRENT_DIRECTORY, canonical: CURRENT_DIRECTORY } }
      : path.endsWith('/session/active') ? {}
        : { data: [] };
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  },
});

const session = (id: string, updated: number, archived = false, directory = DIRECTORY): Session => ({
  id,
  projectID: 'project',
  directory,
  title: id,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: archived ? { created: 1, updated, archived: updated } : { created: 1, updated },
  model: { providerID: 'anthropic', id: 'claude', variant: 'high' },
  agent: 'build',
});

type Collection = ReturnType<typeof useSessionProjectCollection>;

let directoryStore: ReturnType<typeof useDirectoryStore> | null = null;
let collection: Collection | null = null;
let workingKeys: string[] = [];

const Probe = () => {
  directoryStore = useDirectoryStore(DIRECTORY, { bootstrap: false });
  collection = useSessionProjectCollection({ knownDirectories: KNOWN_DIRECTORIES, isVSCode: false, isVisible: false });
  const live = useSidebarLiveFacts(true);
  workingKeys = orderSidebarWorks(collection.orderedSessions, buildSidebarWorkIndex([]), () => true, undefined, undefined, live.activeIds)
    .filter((ref) => buildSidebarWorkFacts(ref, { sessionById: collection!.sessionById, childrenMap: collection!.childrenMap, live, runKeyBySessionId: new Map(), planSessionIds: new Set(), folderByMember: new Map() }).running)
    .map((ref) => ref.key);
  return null;
};

const collectionIds = (key: 'sessions' | 'rootSessions' | 'orderedSessions'): string[] => (
  collection?.[key].map((entry) => entry.id) ?? []
);

describe('useSessionProjectCollection archive coverage', () => {
  let dom: ReturnType<typeof installHookTestDom>;
  let root: Root;
  let restoreSpies: Array<() => void>;
  let restoreWarmingRefresh: () => void;
  let initialGlobalState: ReturnType<typeof useGlobalSessionsStore.getState>;
  let initialStatusState: ReturnType<typeof useGlobalSessionStatusStore.getState>;
  let previousSurface: typeof window.__OPENCHAMBER_SURFACE__;

  const render = async () => {
    await act(async () => root.render(
      <SyncProvider sdk={createSdk()} directory="">
        <Probe />
      </SyncProvider>,
    ));
  };

  const seedDirectory = async (sessions: Session[]) => {
    await act(async () => directoryStore!.setState({ session: sessions }));
  };

  const seedGlobal = async (activeSessions: Session[], archivedSessions: Session[]) => {
    await act(async () => useGlobalSessionsStore.getState().applySnapshot(activeSessions, archivedSessions));
  };

  beforeEach(() => {
    dom = installHookTestDom();
    previousSurface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = 'desktop';
    initialGlobalState = useGlobalSessionsStore.getState();
    initialStatusState = useGlobalSessionStatusStore.getState();
    resetSessionOrdering();
    const spies = [
      spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/home' }),
      spyOn(opencodeClient, 'getFilesystemHome').mockResolvedValue('/home'),
      spyOn(opencodeClient, 'getLocation').mockResolvedValue({
        directory: CURRENT_DIRECTORY,
        project: { id: 'project', directory: CURRENT_DIRECTORY, canonical: CURRENT_DIRECTORY },
      }),
      spyOn(opencodeClient, 'getConfig').mockResolvedValue({}),
      spyOn(opencodeClient, 'listProjects').mockResolvedValue([]),
    ];
    restoreSpies = spies.map((spy) => () => spy.mockRestore());
    const warmingRefresh = spyOn(useSessionWarmingStore.getState(), 'refresh').mockResolvedValue();
    restoreWarmingRefresh = () => warmingRefresh.mockRestore();
    root = createRoot(dom.container);
    directoryStore = null;
    collection = null;
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useGlobalSessionsStore.setState(initialGlobalState, true);
    useGlobalSessionStatusStore.setState(initialStatusState, true);
    resetSessionOrdering();
    restoreSpies.forEach((restore) => restore());
    restoreWarmingRefresh();
    window.__OPENCHAMBER_SURFACE__ = previousSurface;
    dom.restore();
  });

  test('reacts to CLI busy and idle status in an external linked worktree without loading that directory', async () => {
    await render();
    const cli = session('cli', 20, false, '/Users/techflow/Documents/mittr-craft-lanes/companion-2');
    await seedGlobal([cli], []);
    expect(collectionIds('orderedSessions')).not.toContain('cli');
    await act(async () => replaceGlobalSessionStatusById(new Map([['cli', { directory: cli.directory, status: { type: 'busy' } }]])));
    expect(collectionIds('orderedSessions')).toContain('cli');
    await act(async () => replaceGlobalSessionStatusById(new Map([['cli', { directory: cli.directory, status: { type: 'idle' } }]])));
    expect(collectionIds('orderedSessions')).not.toContain('cli');
  });

  test('loads a globally running CLI session absent from every loaded session source', async () => {
    await render();
    await seedGlobal([], []);
    const cli = session('unloaded-cli', 20, false, '/external/linked-worktree');
    const read = spyOn(opencodeClient, 'getSession').mockResolvedValue(cli);
    try {
      await act(async () => replaceGlobalSessionStatusById(new Map([[cli.id, { directory: cli.directory, status: { type: 'busy' } }]])));
      expect(read.mock.calls[0]?.slice(0, 2)).toEqual([cli.id, cli.directory]);
      expect(read.mock.calls[0]?.[2] instanceof AbortSignal).toBe(true);
      expect(collectionIds('orderedSessions')).toContain(cli.id);
      expect(workingKeys).toEqual(['session:unloaded-cli']);
      expect(collection?.sessionById.get(cli.id)?.title).toBe(cli.title);
      await act(async () => replaceGlobalSessionStatusById(new Map([[cli.id, { directory: cli.directory, status: { type: 'retry', attempt: 1, message: 'Retry', next: 30 } }]])));
      expect(collectionIds('orderedSessions')).toContain(cli.id);
      expect(workingKeys).toEqual(['session:unloaded-cli']);
      await act(async () => replaceGlobalSessionStatusById(new Map()));
      expect(collectionIds('orderedSessions')).not.toContain(cli.id);
      expect(workingKeys).toEqual([]);
    } finally { read.mockRestore(); }
  });

  test('does not restore a session when its lookup finishes after the run becomes idle', async () => {
    await render();
    await seedGlobal([], []);
    const cli = session('late-cli', 20, false, '/another-project');
    let resolve: (value: Session) => void = () => {};
    const read = spyOn(opencodeClient, 'getSession').mockImplementation(() => new Promise<Session>((done) => { resolve = done; }));
    try {
      await act(async () => replaceGlobalSessionStatusById(new Map([[cli.id, { directory: cli.directory, status: { type: 'busy' } }]])));
      expect(read.mock.calls.length).toBe(1);
      await act(async () => replaceGlobalSessionStatusById(new Map()));
      await act(async () => resolve(cli));
      expect(read.mock.calls[0]?.[2]?.aborted).toBe(true);
      expect(collectionIds('orderedSessions')).not.toContain(cli.id);
      expect(workingKeys).toEqual([]);
    } finally { read.mockRestore(); }
  });

  test('keeps an unloaded CLI lookup alive while another running session changes status', async () => {
    await render();
    const other = session('other', 10);
    await seedGlobal([other], []);
    const cli = session('unloaded-cli', 20, false, '/external/linked-worktree');
    let resolve: (value: Session) => void = () => {};
    const read = spyOn(opencodeClient, 'getSession').mockImplementation(() => new Promise<Session>((done) => { resolve = done; }));
    try {
      await act(async () => applyGlobalSessionStatusEvent(cli.directory, { type: 'session.status', properties: { sessionID: cli.id, status: { type: 'busy' } } }));
      const finish = resolve;
      await act(async () => applyGlobalSessionStatusEvent(other.directory, { type: 'session.status', properties: { sessionID: other.id, status: { type: 'busy' } } }));
      await act(async () => applyGlobalSessionStatusEvent(cli.directory, { type: 'session.status', properties: { sessionID: cli.id, status: { type: 'retry', attempt: 1, message: 'Retry', next: 30 } } }));
      await act(async () => finish(cli));
      expect(workingKeys).toContain('session:unloaded-cli');
      expect(read.mock.calls).toHaveLength(1);
      await act(async () => applyGlobalSessionStatusEvent(cli.directory, { type: 'session.idle', properties: { sessionID: cli.id } }));
      expect(workingKeys).not.toContain('session:unloaded-cli');
    } finally { read.mockRestore(); }
  });

  test('replaces a pending lookup when the running session moves directories', async () => {
    await render();
    await seedGlobal([], []);
    const cli = session('moving-cli', 20, false, '/external/new-worktree');
    const finish: Array<(value: Session) => void> = [];
    const read = spyOn(opencodeClient, 'getSession').mockImplementation(() => new Promise<Session>((done) => { finish.push(done); }));
    try {
      await act(async () => applyGlobalSessionStatusEvent('/external/old-worktree', { type: 'session.status', properties: { sessionID: cli.id, status: { type: 'busy' } } }));
      await act(async () => applyGlobalSessionStatusEvent(cli.directory, { type: 'session.status', properties: { sessionID: cli.id, status: { type: 'busy' } } }));
      expect(read.mock.calls[0]?.[2]?.aborted).toBe(true);
      expect(read.mock.calls[1]?.slice(0, 2)).toEqual([cli.id, cli.directory]);
      await act(async () => finish[1](cli));
      await act(async () => finish[0](session(cli.id, 10, false, '/external/old-worktree')));
      expect(collection?.sessionById.get(cli.id)?.directory).toBe(cli.directory);
      expect(workingKeys).toContain('session:moving-cli');
    } finally { read.mockRestore(); }
  });

  test('omits an archived global session when a directory store retains its active copy', async () => {
    await render();
    await seedGlobal([session(ACTIVE_ID, 20)], [session(ARCHIVED_ID, 30, true)]);
    await seedDirectory([session(ARCHIVED_ID, 30), session(UNKNOWN_ID, 40)]);

    for (const key of ['sessions', 'rootSessions', 'orderedSessions'] as const) {
      expect(collectionIds(key)).not.toContain(ARCHIVED_ID);
      expect(collectionIds(key)).toContain(ACTIVE_ID);
      expect(collectionIds(key)).toContain(UNKNOWN_ID);
      expect(collectionIds(key)).toHaveLength(2);
    }
  });

  test('uses raw archive membership when the archived display excludes a deleted worktree', async () => {
    await render();
    await seedGlobal(
      [session(ACTIVE_ID, 20)],
      [session(ARCHIVED_ID, 30, true, '/fixture/deleted-worktree')],
    );
    await seedDirectory([session(ARCHIVED_ID, 30), session(UNKNOWN_ID, 40)]);

    expect(useGlobalSessionsStore.getState().archivedSessions.map((entry) => entry.id)).toContain(ARCHIVED_ID);
    expect(collection?.archivedSessions).toEqual([]);
    for (const key of ['sessions', 'rootSessions', 'orderedSessions'] as const) {
      expect(collectionIds(key)).not.toContain(ARCHIVED_ID);
      expect(collectionIds(key)).toContain(UNKNOWN_ID);
    }
  });

  test('updates the live gap when archive membership arrives and restores one authoritative row', async () => {
    await render();
    await seedGlobal([session(ACTIVE_ID, 20)], []);
    await seedDirectory([session(ARCHIVED_ID, 30), session(UNKNOWN_ID, 40)]);
    expect(collectionIds('sessions')).toContain(ARCHIVED_ID);

    await seedGlobal([session(ACTIVE_ID, 20)], [session(ARCHIVED_ID, 30, true)]);
    expect(collectionIds('sessions')).not.toContain(ARCHIVED_ID);

    await seedGlobal([session(ACTIVE_ID, 20), session(ARCHIVED_ID, 50)], []);
    expect(collectionIds('sessions').filter((id) => id === ARCHIVED_ID)).toHaveLength(1);
  });

  test('keeps the collection stable for time-only updates to a globally covered directory record', async () => {
    await render();
    await seedGlobal([session(ACTIVE_ID, 20)], []);
    await seedDirectory([session(ACTIVE_ID, 20), session(UNKNOWN_ID, 40)]);
    const sessions = collection?.sessions;
    const rootSessions = collection?.rootSessions;
    const orderedSessions = collection?.orderedSessions;

    await seedDirectory([session(ACTIVE_ID, 21), session(UNKNOWN_ID, 40)]);

    expect(collection?.sessions).toBe(sessions);
    expect(collection?.rootSessions).toBe(rootSessions);
    expect(collection?.orderedSessions).toBe(orderedSessions);
  });
});
