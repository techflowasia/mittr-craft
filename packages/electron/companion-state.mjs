// Pure state derivation and boundary schemas for the floating desktop companion ("Mittr").
// Kept free of Electron imports so it can be unit-tested directly under Node.

import { z } from 'zod';

export const clampCompanionScale = (value) => Number.isFinite(value) ? Math.max(0.5, Math.min(2, value)) : 1;

export const resolveCompanionBounds = ({ scale = 1, position = null }, displays, primary) => {
  const size = clampCompanionScale(scale);
  const width = Math.round(Math.max(280, 312 * size));
  const height = Math.round(120 + 124 * size);
  const display = position && displays.find(({ workArea: a }) => position.x >= a.x && position.x < a.x + a.width && position.y >= a.y && position.y < a.y + a.height);
  const area = (display || primary).workArea;
  const x = display ? position.x : area.x + area.width - width - 20;
  const y = display ? position.y : area.y + area.height - height - 20;
  return { x: Math.round(Math.max(area.x, Math.min(x, area.x + area.width - width))), y: Math.round(Math.max(area.y, Math.min(y, area.y + area.height - height))), width, height };
};

export const companionGesture = (start, cursor) => {
  const dx = cursor.x - start.cursor.x;
  const dy = cursor.y - start.cursor.y;
  const dragged = Boolean(start.dragged || Math.hypot(dx, dy) >= 5);
  const resizeDelta = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
  return { dragged, x: start.bounds.x + dx, y: start.bounds.y + dy, scale: start.mode === 'resize' ? clampCompanionScale(start.scale + resizeDelta / 124) : start.scale };
};

export const isCompanionAppWindow = (window) => Boolean(
  window && !window.isDestroyed() && window.__ocCompanion !== true,
);

export const hasVisibleCompanionAppWindow = (windows) => windows.some(
  (window) => isCompanionAppWindow(window) && window.isVisible() && !window.isMinimized(),
);

export const COMPANION_MOODS = ['idle', 'working', 'asking', 'celebrate', 'alert', 'sleepy'];

export const COMPANION_NOTIFICATION_TTL_MS = 15_000;
export const COMPANION_SLEEPY_AFTER_MS = 5 * 60_000;
export const COMPANION_CELEBRATE_TTL_MS = 10 * 60_000;

const CompanionSessionSchema = z.object({
  id: z.string().catch(''),
  title: z.string().catch(''),
  subtitle: z.string().catch(''),
  status: z.enum(['idle', 'busy', 'retry']).catch('idle'),
  unseen: z.number().catch(0),
  hasError: z.boolean().catch(false),
  directory: z.string().catch(''),
});

const CompanionApprovalSchema = z.object({
  kind: z.enum(['permission', 'form']).catch('permission'),
  id: z.string().catch(''),
  sessionId: z.string().catch(''),
  sessionTitle: z.string().catch(''),
  label: z.string().catch(''),
  directory: z.string().catch(''),
});

const CompanionSnapshotSchema = z.object({
  sessions: z.array(CompanionSessionSchema).catch([]),
  approvals: z.array(CompanionApprovalSchema).catch([]),
});

const CompanionNotificationSchema = z.object({
  title: z.string().catch(''),
  body: z.string().catch(''),
  sessionId: z.string().catch(''),
  directory: z.string().catch(''),
  isError: z.boolean().catch(false),
  kind: z.string().catch(''),
  receivedAt: z.number().catch(0),
});

const CompanionActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('dismiss') }),
  z.object({
    type: z.literal('open'),
    sessionId: z.string().catch(''),
    directory: z.string().catch(''),
  }),
  z.object({
    type: z.literal('respond-permission'),
    id: z.string().min(1),
    sessionId: z.string().min(1),
    response: z.enum(['once', 'always', 'reject']),
  }),
]);

export const parseCompanionSnapshot = (raw) => {
  const parsed = CompanionSnapshotSchema.safeParse(raw);
  return parsed.success ? parsed.data : { sessions: [], approvals: [] };
};

export const parseCompanionNotification = (raw, receivedAt) => {
  const parsed = CompanionNotificationSchema.safeParse(raw);
  if (!parsed.success) return null;
  return {
    ...parsed.data,
    receivedAt: receivedAt ?? parsed.data.receivedAt,
  };
};

export const parseCompanionAction = (raw) => {
  const parsed = CompanionActionSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

const truncate = (value, max) => {
  const text = value.trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
};

const isErrorNotification = (notification) => {
  if (notification.isError || notification.kind === 'error') return true;
  const hay = `${notification.title} ${notification.body}`.toLowerCase();
  return /\b(error|failed|failure|crash|crashed|exception)\b/.test(hay);
};

/**
 * Pure derivation of the companion's mood, speech bubble, and target action
 * from the latest live tray snapshot and recent notification.
 */
export const deriveCompanionState = ({
  snapshot = null,
  notification = null,
  completedSessionIds = null,
  erroredSessionIds = null,
  interruptingErrorSessionIds = new Set(),
  idleSinceMs = 0,
  nowMs = Date.now(),
} = {}) => {
  const parsedSnapshot = parseCompanionSnapshot(snapshot);
  const parsedNotification = notification ? parseCompanionNotification(notification) : null;
  const { sessions, approvals } = parsedSnapshot;

  // 1. Blocking approval / question takes top priority.
  if (approvals.length > 0) {
    const first = approvals[0];
    const isPermission = first.kind === 'permission';
    const extra = approvals.length > 1 ? ` (+${approvals.length - 1})` : '';
    const who = truncate(first.sessionTitle || 'งานที่กำลังทำ', 32);
    const what = first.label
      ? truncate(isPermission ? `ขออนุมัติ: ${first.label}` : first.label, 72)
      : (isPermission ? 'ขออนุญาตก่อนทำขั้นตอนถัดไปนะ' : 'มีคำถามรอคำตอบจากคุณอยู่');
    return {
      mood: 'asking',
      badge: `${isPermission ? 'ขออนุญาต' : 'มีคำถาม'}${extra}`,
      title: who,
      detail: what,
      sessionId: first.sessionId,
      directory: first.directory,
      approval: isPermission && first.id && first.sessionId
        ? { id: first.id, sessionId: first.sessionId, kind: 'permission' }
        : null,
    };
  }

  // 2. Fresh native notification (within TTL).
  if (parsedNotification && nowMs - parsedNotification.receivedAt <= COMPANION_NOTIFICATION_TTL_MS) {
    const errorLike = isErrorNotification(parsedNotification);
    return {
      mood: errorLike ? 'alert' : 'celebrate',
      badge: errorLike ? 'แจ้งเตือน' : 'อัปเดต',
      title: truncate(parsedNotification.title || 'MittrCraft', 36),
      detail: truncate(parsedNotification.body || (errorLike ? 'มีบางอย่างต้องช่วยเช็กหน่อย' : 'เรียบร้อยแล้ว! แตะเพื่อดูเลย'), 72),
      sessionId: parsedNotification.sessionId,
      directory: parsedNotification.directory,
      approval: null,
    };
  }

  // 3. Any session currently flagged with an error.
  const hasActiveWork = sessions.some((s) => s.status === 'busy' || s.status === 'retry');
  const errored = sessions.filter((s) => s.hasError && (erroredSessionIds === null || erroredSessionIds.has(s.id)) && (!hasActiveWork || interruptingErrorSessionIds.has(s.id)));
  if (errored.length > 0) {
    const first = errored[0];
    const extra = errored.length > 1 ? ` (+${errored.length - 1})` : '';
    return {
      mood: 'alert',
      badge: `มีปัญหา${extra}`,
      title: truncate(first.title || 'งานเกิดข้อผิดพลาด', 36),
      detail: 'เอ๊ะ เจอปัญหานิดหน่อย แตะเพื่อเข้ามาดูเลย',
      sessionId: first.id,
      directory: first.directory,
      approval: null,
    };
  }

  // 4. Active working or retrying sessions.
  const active = sessions.filter((s) => s.status === 'busy' || s.status === 'retry');
  if (active.length > 0) {
    const first = active[0];
    const extra = active.length > 1 ? ` (+อีก ${active.length - 1} งาน)` : '';
    const isRetry = first.status === 'retry';
    const context = first.subtitle ? ` · ${truncate(first.subtitle, 28)}` : '';
    return {
      mood: 'working',
      badge: isRetry ? 'กำลังลองใหม่' : 'กำลังทำงาน',
      title: truncate(first.title || 'กำลังลุยงานให้', 36),
      detail: isRetry
        ? `กำลังลองใหม่อีกรอบนะ${context}${extra}`
        : `กำลังลงมือทำอยู่เลย${context}${extra}`,
      sessionId: first.id,
      directory: first.directory,
      approval: null,
    };
  }

  // 5. Finished sessions with unseen updates.
  const unseen = sessions.filter((s) => s.unseen > 0 && (completedSessionIds === null || completedSessionIds.has(s.id)));
  if (unseen.length > 0) {
    const first = unseen[0];
    const extra = unseen.length > 1 ? ` (+อีก ${unseen.length - 1})` : '';
    return {
      mood: 'celebrate',
      badge: `เสร็จแล้ว${extra}`,
      title: truncate(first.title || 'งานเสร็จเรียบร้อย', 36),
      detail: 'ทำเสร็จแล้ว! แตะเพื่อเข้ามาตรวจดูได้เลย',
      sessionId: first.id,
      directory: first.directory,
      approval: null,
    };
  }

  // 6. Idle for a while -> sleepy.
  if (idleSinceMs > 0 && nowMs - idleSinceMs >= COMPANION_SLEEPY_AFTER_MS) {
    return {
      mood: 'sleepy',
      badge: 'พักแป๊บ',
      title: 'งีบอยู่เบาๆ นะ…',
      detail: 'เรียกได้ตลอด แตะเพื่อกลับเข้า MittrCraft',
      sessionId: '',
      directory: '',
      approval: null,
    };
  }

  // 7. Calm ready state.
  return {
    mood: 'idle',
    badge: 'พร้อมช่วย',
    title: 'Mittr รออยู่ตรงนี้นะ',
    detail: 'แตะเพื่อเปิด MittrCraft กลับมาได้เลย',
    sessionId: '',
    directory: '',
    approval: null,
  };
};
