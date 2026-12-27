import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type {
  WebhookContent,
  WebhookReader,
  WebhookRequest,
} from '../../../src/contract/webhook';
import { createError } from '../../../src/model/errors';
import { TenantId } from '../../../src/model/primitives';
import { err, ok } from '../../../src/model/result';
import { readWebhook } from '../../../src/runtime/webhook';
import type { ReadWebhookArguments } from '../../../src/runtime/webhook';
import { mockLogger } from '../../../src/testkit/logger';
import { fakeConnector } from './fake-connector';

const [ACME, OTHER] = [TenantId.parse('t1'), TenantId.parse('t2')];
// What plain JavaScript can pass, where the compiler stops TypeScript.
const asBody = z.custom<string>(() => true);

function setup(answer: ReturnType<WebhookReader['read']>) {
  const seen: { request: WebhookRequest; secret: string }[] = [];
  const connector = fakeConnector({
    webhooks: {
      read: (request, secret) => {
        seen.push({ request, secret });
        return answer;
      },
    },
  });
  const logger = mockLogger();
  const read = async (change: Partial<ReadWebhookArguments> = {}) =>
    await readWebhook({
      connector,
      options: {},
      logger,
      secret: 's1',
      headers: {},
      body: '{}',
      ...change,
    });
  return { read, seen, logger };
}

const says = (content: WebhookContent) => setup(ok(content));

describe('reading a webhook', () => {
  it('says once for each company which types changed', async () => {
    const { read } = says({
      changes: [
        { tenantId: ACME, types: ['invoice', 'bill'] },
        { tenantId: OTHER, types: ['contact'] },
        { tenantId: ACME, types: ['bill', 'payment'] },
      ],
    });
    expect(await read()).toEqual(
      ok({
        reply: { status: 200, body: '' },
        changes: [
          { companyId: 't1', types: ['invoice', 'bill', 'payment'] },
          { companyId: 't2', types: ['contact'] },
        ],
      }),
    );
  });

  it('leaves out a company where nothing changed that the model knows', async () => {
    const { read } = says({ changes: [{ tenantId: ACME, types: [] }] });
    expect(await read()).toMatchObject({ ok: true, value: { changes: [] } });
  });

  it('gives back the text that the system asks for', async () => {
    const { read } = says({ changes: [], answer: 'token-1' });
    expect(await read()).toMatchObject({
      value: { reply: { status: 200, body: 'token-1' } },
    });
  });

  it('answers 401 to a webhook that the system did not send', async () => {
    const { read } = setup(err(createError('permission_denied')));
    expect(await read()).toEqual(
      ok({ reply: { status: 401, body: '' }, changes: [] }),
    );
  });

  it('gives the connector names in small letters', async () => {
    const { read, seen } = says({ changes: [] });
    await read({
      headers: { 'X-Sign': 'abc', Accept: ['a', 'b'], none: undefined },
      query: { Token: 'q' },
    });
    const [{ request, secret } = { request: undefined, secret: '' }] = seen;
    expect(secret).toBe('s1');
    expect(request?.headers).toEqual({ 'x-sign': 'abc', accept: 'a, b' });
    expect(request?.query).toEqual({ token: 'q' });
    expect(request?.body).toBe('{}');
  });

  it('refuses a body that was parsed, before the connector sees it', async () => {
    const { read, seen } = says({ changes: [] });
    expect(await read({ body: asBody.parse({ events: [] }) })).toMatchObject({
      error: { code: 'validation_failed', issues: [{ path: 'body' }] },
    });
    expect(seen).toEqual([]);
  });

  it('is unsupported by a connector that reads none', async () => {
    const { read } = says({ changes: [] });
    expect(await read({ connector: fakeConnector({}) })).toMatchObject({
      error: { code: 'unsupported' },
    });
  });

  it('passes on the other errors of the connector', async () => {
    const wrong = err(createError('response_invalid'));
    expect(await setup(wrong).read()).toEqual(wrong);
    const refused = err(createError('config_invalid'));
    const connector = { ...fakeConnector({}), configure: () => refused };
    expect(await setup(wrong).read({ connector })).toEqual(refused);
  });

  it('does not pass on what is not in the contract', async () => {
    const odd = z.custom<WebhookContent>(() => true).parse({ changes: [{}] });
    const { read, logger } = says(odd);
    expect(await read()).toEqual(err(createError('response_invalid')));
    expect(logger.entries).toMatchObject([
      { event: 'answer_invalid', fields: { operation: 'webhook' } },
    ]);
  });
});

/** The system signs with one secret. */
function signedWith(right: string) {
  const tried: string[] = [];
  const connector = fakeConnector({
    webhooks: {
      read: (_request, secret) => {
        tried.push(secret);
        return secret === right
          ? ok({ changes: [{ tenantId: ACME, types: ['bill'] }] })
          : err(createError('permission_denied'));
      },
    },
  });
  const read = async (secret: readonly string[]) =>
    await readWebhook({
      connector,
      options: {},
      logger: mockLogger(),
      secret,
      headers: {},
      body: 'x',
    });
  return { read, tried };
}

describe('a webhook with several secrets', () => {
  it('is read with the one that it was signed with', async () => {
    const { read, tried } = signedWith('b');
    expect(await read(['a', 'b', 'c'])).toMatchObject({
      value: { changes: [{ companyId: 't1', types: ['bill'] }] },
    });
    expect(tried).toEqual(['a', 'b']);
  });

  it('is refused when none is right, or there is none yet', async () => {
    const { read, tried } = signedWith('b');
    const refused = ok({ reply: { status: 401, body: '' }, changes: [] });
    expect(await read(['a', 'c'])).toEqual(refused);
    expect(await read([])).toEqual(refused);
    expect(tried).toEqual(['a', 'c']);
  });
});

const asking = (code: string) =>
  fakeConnector({
    webhooks: {
      read: () => err(createError('permission_denied')),
      confirmOf: ({ body }) =>
        body === 'ask' ? { tenantId: ACME, code } : undefined,
    },
  });

describe('a request that asks whether the address is right', () => {
  it('gives the code to confirm it with, before there is a secret', async () => {
    const { read } = says({ changes: [] });
    expect(
      await read({ connector: asking('1 abc'), secret: [], body: 'ask' }),
    ).toEqual(
      ok({
        reply: { status: 200, body: '' },
        changes: [],
        confirm: { companyId: 't1', code: '1 abc' },
      }),
    );
  });

  it('is not taken for a webhook, and no webhook for it', async () => {
    const { read } = says({ changes: [] });
    expect(await read({ connector: asking('1 abc') })).toMatchObject({
      value: { reply: { status: 401 } },
    });
    expect(await read({ connector: asking(''), body: 'ask' })).toMatchObject({
      error: { code: 'response_invalid' },
    });
  });
});

describe('the signature of a webhook', () => {
  // These bytes are not text, so a body that was made into text has another signature.
  const bytes = new Uint8Array([0xff, 0x00, 0x7b]);
  const right = createHmac('sha256', 'key').update(bytes).digest('base64');

  it.each([
    ['the right one', right, 'key', true],
    ['one made with another secret', right, 'other', false],
    ['another one of the same length', `A${right.slice(1)}`, 'key', false],
    ['a short one', 'abc', 'key', false],
    ['none', undefined, 'key', false],
  ])(
    'is compared with the bytes: %s',
    async (_name, sign, secret, expected) => {
      const { read, seen } = says({ changes: [] });
      await read({ body: bytes });
      expect(seen[0]?.request.isSigned(sign, secret)).toBe(expected);
    },
  );

  it('can be of a body that is text', async () => {
    const { read, seen } = says({ changes: [] });
    const sign = createHmac('sha256', 'key').update('{}').digest('base64');
    await read();
    expect(seen[0]?.request.isSigned(sign, 'key')).toBe(true);
  });

  it.each([
    ['the right one', 'made from it', 'key', true],
    ['one of another text', 'other', 'key', false],
    ['one made with another secret', 'made from it', 'other', false],
    ['none', undefined, 'key', false],
  ])(
    'can be of a text made from the body: %s',
    async (_name, text, secret, expected) => {
      const { read, seen } = says({ changes: [] });
      const sign =
        text === undefined
          ? undefined
          : createHmac('sha256', secret).update(text).digest('base64');
      await read();
      const request = seen[0]?.request;
      expect(request?.isTextSigned('made from it', sign, 'key')).toBe(expected);
    },
  );
});
