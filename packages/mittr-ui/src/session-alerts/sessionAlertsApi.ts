import { z } from 'zod';
import { runtimeFetch } from '../../../ui/src/lib/runtime-fetch';

export const SESSION_EVENTS = ['session.idle', 'form.created', 'permission.asked', 'goal.blocked', 'goal.completed'] as const;
const settingsSchema = z.object({
  webhookUrl: z.string(),
  events: z.record(z.enum(SESSION_EVENTS), z.boolean()),
  hasSecret: z.boolean(),
  canChange: z.boolean(),
});
export type SessionAlertSettings = z.infer<typeof settingsSchema>;
export type SessionAlertPatch = { webhookUrl?: string; secret?: string; events?: Partial<SessionAlertSettings['events']> };
type AlertFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function createSessionAlertsApi(fetchImpl: AlertFetch = runtimeFetch) {
  const request = async (path: string, method: string, body?: SessionAlertPatch) => {
    const response = await fetchImpl(path, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    const result: unknown = await response.json();
    if (!response.ok) {
      const parsed = z.object({ error: z.string() }).safeParse(result);
      throw new Error(parsed.success ? parsed.data.error : 'Session alert request failed');
    }
    return result;
  };
  return {
    load: async () => settingsSchema.parse(await request('/api/mittr/session-alerts', 'GET')),
    save: async (patch: SessionAlertPatch) => settingsSchema.parse(await request('/api/mittr/session-alerts', 'PUT', patch)),
    test: async () => { await request('/api/mittr/session-alerts/test', 'POST'); },
  };
}
