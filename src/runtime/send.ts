import type { Clock } from '../contract/clock';
import type {
  HttpAuth,
  HttpBody,
  HttpRequest,
  HttpResponse,
} from '../contract/http';
import type { Limit, Limiter } from '../contract/limiter';
import { toBuffer, toMultipart } from './multipart';
import { startDeadline, unlessAborted } from './deadline';

const TIMEOUT_MS = 30_000;

/** What it takes to send one request. */
export interface Line {
  readonly fetch: typeof globalThis.fetch;
  readonly clock: Clock;
  readonly limiter: Limiter;
  readonly limits: readonly Limit[];
  /** The signal of the caller. */
  readonly signal: AbortSignal;
  /** How long a request that sets no time of its own may take. */
  readonly timeoutMs?: number | undefined;
}

/** Why no response came. */
export type Failure = 'aborted' | 'timeout' | 'unavailable';

interface Content {
  readonly type: string;
  readonly body: string | ArrayBuffer;
}

function toContent(body: HttpBody): Content {
  switch (body.kind) {
    case 'json':
      return { type: 'application/json', body: JSON.stringify(body.value) };
    case 'form':
      return {
        type: 'application/x-www-form-urlencoded',
        body: new URLSearchParams(body.value).toString(),
      };
    case 'bytes':
      return {
        type: body.contentType,
        body: toBuffer(Buffer.from(body.base64, 'base64')),
      };
    case 'multipart':
      return toMultipart(body.parts);
    case 'text':
    default:
      return { type: body.contentType, body: body.value };
  }
}

function toUrl({ url, query = {} }: HttpRequest): string {
  const full = new URL(url);
  for (const [name, value] of Object.entries(query)) {
    full.searchParams.append(name, value);
  }
  // Every server reads %20 as a space. Some read + as a plus sign.
  full.search = full.search.replaceAll('+', '%20');
  return full.href;
}

function toAuthorization(auth: HttpAuth, token: string): string | undefined {
  if (auth === 'none') {
    return undefined;
  }
  if (auth === 'bearer') {
    return `Bearer ${token}`;
  }
  if (auth.kind === 'token') {
    return `${auth.scheme} ${token}`;
  }
  const pair = Buffer.from(`${auth.user}:${auth.password}`, 'utf8');
  return `Basic ${pair.toString('base64')}`;
}

interface Init {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string | ArrayBuffer;
}

function toInit(request: HttpRequest, token: string): Init {
  const headers = new Headers(request.headers);
  const authorization = toAuthorization(request.auth ?? 'bearer', token);
  if (authorization !== undefined) {
    headers.set('authorization', authorization);
  }
  const { method } = request;
  if (request.body === undefined) {
    return { method, headers: Object.fromEntries(headers) };
  }
  const { type, body } = toContent(request.body);
  headers.set('content-type', type);
  return { method, headers: Object.fromEntries(headers), body };
}

interface Outgoing extends Init {
  readonly url: string;
  readonly signal: AbortSignal;
  readonly wantsBytes?: true | undefined;
}

/** The body as bytes, and as text too, so that a refusal can be read. */
async function readBytes(
  response: Readonly<Pick<Response, 'arrayBuffer'>>,
): Promise<Pick<HttpResponse, 'bodyText' | 'bodyBase64'>> {
  const bytes = Buffer.from(await response.arrayBuffer());
  return {
    bodyText: bytes.toString('utf8'),
    bodyBase64: bytes.toString('base64'),
  };
}

/**
 * Sends the request when the limiter lets it. Nothing when the signal aborted first. The host may
 * supply a fetch that does not stop then, for example one that wraps the request in another one, so
 * the wait ends here too.
 */
async function exchange(
  { fetch, limiter, limits }: Line,
  { url, wantsBytes, ...init }: Outgoing,
): Promise<HttpResponse | undefined> {
  const answer = async (): Promise<HttpResponse> => {
    const response = await fetch(url, init);
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      ...(wantsBytes === true
        ? await readBytes(response)
        : { bodyText: await response.text() }),
    };
  };
  const release = await limiter.acquire(limits, init.signal);
  try {
    return await unlessAborted(answer(), init.signal);
  } finally {
    release();
  }
}

/** Sends the request once, and reads the whole response. */
export async function sendOnce(
  line: Line,
  request: HttpRequest,
  token: string,
): Promise<HttpResponse | Failure> {
  // Made out here, so that a mistake in the request is not taken for a network failure.
  const url = toUrl(request);
  const init = toInit(request, token);
  const deadline = startDeadline(
    line.clock,
    request.timeoutMs ?? line.timeoutMs ?? TIMEOUT_MS,
  );
  const signal = AbortSignal.any([line.signal, deadline.signal]);
  try {
    const { wantsBytes } = request;
    const answer = await exchange(line, { ...init, url, signal, wantsBytes });
    if (answer !== undefined) {
      return answer;
    }
  } catch {
    // No answer came. The signals say why.
  } finally {
    deadline.cancel();
  }
  if (line.signal.aborted) {
    return 'aborted';
  }
  return deadline.signal.aborted ? 'timeout' : 'unavailable';
}
