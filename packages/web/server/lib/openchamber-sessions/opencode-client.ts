import { OpenCode } from '@opencode/client';
import { assertOpenCodeApiResponse } from '../opencode/prompt-response.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import type { SessionClient } from './opencode-client-contract.js';
import type { FetchLike } from '../session-response-recovery/admission.js';

const buildDirectoryHeaders = (directory: string | undefined) => {
  const headers: Record<string, string> = {};
  if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
  return headers;
};

export interface OpenCodeClientOptions {
  baseUrl: string;
  headers?: Parameters<typeof OpenCode.make>[0]['headers'];
  directory?: string | undefined;
  fetchImpl?: FetchLike;
}

export function createOpenCodeClient(options: OpenCodeClientOptions): SessionClient;
export function createOpenCodeClient({ baseUrl, headers, directory, fetchImpl = (...args) => globalThis.fetch(...args) }: OpenCodeClientOptions) {
  return OpenCode.make({
    baseUrl,
    headers: { ...headers, ...buildDirectoryHeaders(directory) },
    fetch: async (...args) => {
      const response = await fetchImpl(...args);
      if (response.status === 403) {
        const body: unknown = await response.clone().json().catch(() => null);
        const detail = isRecord(body) ? body : {};
        const refusedDirectory = asNonEmptyString(detail.directory) || directory || 'the requested folder';
        const message = asNonEmptyString(detail.error) || asNonEmptyString(detail.message) || 'Directory access was refused by the engine';
        const hint = detail.code === 'opencode_trust_required'
          ? ' Review and trust this folder configuration in the app, or inspect GET /api/opencode/trust?directory=<path> and explicitly approve its fingerprint with POST /api/opencode/trust.'
          : '';
        throw new OpenChamberControlError(`Cannot open ${refusedDirectory}: ${message}.${hint}`, 403, { code: detail.code, directory: refusedDirectory });
      }
      assertOpenCodeApiResponse(response);
      return response;
    },
  });
}
