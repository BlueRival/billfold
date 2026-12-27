// Records what a live run sends and receives, for diagnosis and as the raw input of fixtures.
// It keeps no headers, and leaves out both bodies of every exchange with a sign-in address, so
// no token is written. The times show how long after a write a read was sent and answered.

import { appendFile } from 'node:fs/promises';
import { resolveServices } from '../../runtime/services';
import type { ServiceOptions } from '../../runtime/services';

/** One line of the file. */
export interface Exchange {
  readonly request: {
    /** When it was sent, in UTC. */
    readonly at: string;
    readonly method: string;
    readonly url: string;
    readonly body?: string;
  };
  readonly response: {
    /** When the answer began to arrive, in UTC. */
    readonly at: string;
    readonly status: number;
    readonly body: string;
  };
}

export interface RecordingSetup extends Pick<
  ServiceOptions,
  'clock' | 'fetch'
> {
  /** The file that each exchange is added to, one JSON line each. */
  readonly path: string;
  /** How the addresses begin whose requests or answers hold tokens. Their bodies are left out. */
  readonly signInUrls: readonly string[];
}

const timeOf = (ms: number): string => new Date(ms).toISOString();

/**
 * A `fetch` that adds each exchange to a file. Every other body is kept whole: remove the data of
 * the company before you make it a fixture.
 */
export function recordingFetch({
  path,
  signInUrls,
  ...options
}: RecordingSetup): typeof globalThis.fetch {
  const { fetch, clock } = resolveServices(options);
  return async (input, init) => {
    const request = new Request(input, init);
    const { method, url } = request;
    const isSecret = signInUrls.some(start => url.startsWith(start));
    const body = isSecret ? '' : await request.clone().text();
    const sentAt = timeOf(clock.now());
    const response = await fetch(request);
    const answeredAt = timeOf(clock.now());
    const exchange: Exchange = {
      request: { at: sentAt, method, url, ...(body === '' ? {} : { body }) },
      response: {
        at: answeredAt,
        status: response.status,
        body: isSecret ? '' : await response.clone().text(),
      },
    };
    await appendFile(path, `${JSON.stringify(exchange)}\n`, { mode: 0o600 });
    return response;
  };
}
