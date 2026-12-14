import { runtimeFetch } from '../../../ui/src/lib/runtime-fetch';
import { z } from 'zod';

export const MOODS = ['idle', 'working', 'asking', 'alert', 'celebrate', 'sleepy'] as const;
const schema = z.object({ enabled: z.boolean(), character: z.enum(['builtin', 'custom']), name: z.string(), pictures: z.array(z.string()), canChange: z.boolean() });
export type CompanionSettings = z.infer<typeof schema>;
export type CompanionPatch = Pick<CompanionSettings, 'enabled' | 'character' | 'name'>;
const route = '/api/mittr/companion';

async function request(method: string, suffix = '', body?: unknown): Promise<CompanionSettings> {
  const response = await runtimeFetch(`${route}${suffix}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value: unknown = await response.json();
  if (!response.ok) throw new Error(z.object({ error: z.string() }).safeParse(value).data?.error ?? 'Could not save companion settings');
  return schema.parse(value);
}
export const companionApi = {
  load: () => request('GET'),
  save: (body: CompanionPatch) => request('PUT', '', body),
  remove: () => request('DELETE'),
  upload: async (filename: string, file: File) => {
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(new Error('Could not read this picture'));
      reader.readAsDataURL(file);
    });
    return request('POST', '/pictures', { filename, type: file.type, data });
  },
};
