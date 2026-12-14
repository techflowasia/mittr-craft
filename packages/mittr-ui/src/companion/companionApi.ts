import { runtimeFetch } from '../../../ui/src/lib/runtime-fetch';
import { z } from 'zod';

export const MOODS = ['idle', 'working', 'asking', 'alert', 'celebrate', 'sleepy'] as const;
const schema = z.object({ enabled: z.boolean(), character: z.enum(['builtin', 'custom']), name: z.string(), scale: z.number().default(1), position: z.object({ x: z.number(), y: z.number(), displayId: z.number().optional() }).nullable().default(null), pictures: z.array(z.string()), canChange: z.boolean() });
export type CompanionSettings = z.infer<typeof schema>;
export type CompanionPatch = Pick<CompanionSettings, 'enabled' | 'character' | 'name'> & Partial<Pick<CompanionSettings, 'scale' | 'position'>>;
const route = '/api/mittr/companion';
export function companionUploadError(file: Pick<File, 'size' | 'type'>): 'tooLarge' | 'invalid' | null {
  if (file.size > 2 * 1024 * 1024) return 'tooLarge';
  return ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) ? null : 'invalid';
}

export function companionRequestError(message: string, status: number): string {
  return status === 413 || message === 'Invalid request body' || message === 'Choose a picture no larger than 2 MB' ? 'tooLarge' : 'invalid';
}

async function request(method: string, suffix = '', body?: unknown): Promise<CompanionSettings> {
  const response = await runtimeFetch(`${route}${suffix}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value: unknown = await response.json();
  if (!response.ok) throw new Error(companionRequestError(z.object({ error: z.string() }).safeParse(value).data?.error ?? '', response.status));
  return schema.parse(value);
}
export const companionApi = {
  preview: async (slot: string) => {
    const response = await runtimeFetch(`${route}/pictures/${encodeURIComponent(slot)}`);
    if (!response.ok) throw new Error('Could not load picture');
    return URL.createObjectURL(await response.blob());
  },
  load: () => request('GET'),
  save: (body: CompanionPatch) => request('PUT', '', body),
  remove: () => request('DELETE'),
  upload: async (filename: string, file: File) => {
    const error = companionUploadError(file);
    if (error) throw new Error(error);
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(new Error('Could not read this picture'));
      reader.readAsDataURL(file);
    });
    return request('POST', '/pictures', { filename, type: file.type, data });
  },
};
