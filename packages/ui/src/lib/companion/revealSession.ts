import { buildSessionSidebarRowModel, type SessionSidebarRowModelArgs } from '@/components/session/sidebar/sessionSidebarRowModel';
import type { SessionNode } from '@/components/session/sidebar/types';

export const revealCompanionSession = (args: SessionSidebarRowModelArgs, sessionId: string) => {
  const expandedParents = new Set(args.expandedParents);
  const ancestors = new Set<string>();
  const visit = (nodes: readonly SessionNode[], parents: string[] = []) => {
    for (const node of nodes) {
      if (node.session.id === sessionId) for (const parent of parents) ancestors.add(parent);
      visit(node.children, [...parents, node.session.id]);
    }
  };
  for (const section of args.authoritativeSections) for (const group of section.groups) visit(group.sessions);
  if (args.chatGroup) visit(args.chatGroup.sessions);
  for (const id of ancestors) for (const context of ['project', 'tree-chat', 'timeline-mixed', 'mixed-compact', 'activity:work', 'activity:pinned', 'activity:timeline']) {
    expandedParents.add(`${context}:active:${id}`);
    expandedParents.add(`${context}:archived:${id}`);
  }
  const unlimited = new Map(args.visibleCountByContainer);
  const expanded: SessionSidebarRowModelArgs = {
    ...args,
    mode: 'normal' as const,
    singleProjectMode: false,
    collapsedProjects: new Set(),
    collapsedGroups: new Set(),
    collapsedFolders: new Set(),
    collapsedActivities: new Set(),
    expandedParents,
    visibleCountByContainer: unlimited,
  };
  const probe = buildSessionSidebarRowModel(expanded);
  for (const row of probe.rows) if (row.kind === 'show-control') unlimited.set(row.containerKey, Number.MAX_SAFE_INTEGER);
  const wide = buildSessionSidebarRowModel(expanded);
  const target = wide.rows.find(row => row.kind === 'session' && row.node.session.id === sessionId);
  if (!target) return buildSessionSidebarRowModel(args);
  const projects = new Set(args.collapsedProjects);
  const groups = new Set(args.collapsedGroups);
  const folders = new Set(args.collapsedFolders);
  if (target.kind === 'session' && target.projectId) projects.delete(target.projectId);
  for (const key of groups) if (target.key.includes(key)) groups.delete(key);
  for (const row of wide.rows) {
    if (row.kind === 'project-header' && target.kind === 'session' && row.section.project.id === target.projectId) projects.delete(row.section.project.id);
    if (row.kind === 'group-header' && target.key.startsWith(row.key.slice(0, -7))) {
      groups.delete(row.groupKey);
    }
    if (row.kind === 'folder-header' && target.key.startsWith(row.key)) folders.delete(row.folder.id);
  }
  const visible = new Map(args.visibleCountByContainer);
  for (const row of wide.rows) if (row.kind === 'show-control' && target.key.startsWith(row.key.slice(0, -5))) visible.set(row.containerKey, Number.MAX_SAFE_INTEGER);
  return buildSessionSidebarRowModel({ ...args, mode: 'normal', singleProjectId: target.kind === 'session' ? target.projectId : args.singleProjectId, collapsedProjects: projects, collapsedGroups: groups, collapsedFolders: folders, collapsedActivities: new Set(), expandedParents, visibleCountByContainer: visible });
};
