import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { FakeClock } from '../../../src/testkit/clock';
import { recordingFetch } from '../../../src/testkit/live/record';

const API = 'https://api.example.com/items';
const SIGN_IN = 'https://sign-in.example.com/token';

let folder = '';

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'record-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true });
});

// A recorder with a mock network that takes 250 ms to answer, by a mock clock.
function recorder(path: string): typeof globalThis.fetch {
  const clock = new FakeClock('2026-01-15T09:00:00.000Z');
  return recordingFetch({
    path,
    signInUrls: [SIGN_IN],
    clock,
    fetch: async () => {
      await clock.advance(250);
      return new Response('{"id":"1"}');
    },
  });
}

test('an exchange holds the times of its request and its answer', async () => {
  const path = join(folder, 'exchanges.jsonl');
  const response = await recorder(path)(API, { method: 'POST', body: '{}' });
  expect(await response.text()).toBe('{"id":"1"}');
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
    request: {
      at: '2026-01-15T09:00:00.000Z',
      method: 'POST',
      url: API,
      body: '{}',
    },
    response: {
      at: '2026-01-15T09:00:00.250Z',
      status: 200,
      body: '{"id":"1"}',
    },
  });
});

test('both bodies of an exchange with a sign-in endpoint are left out', async () => {
  const path = join(folder, 'exchanges.jsonl');
  await recorder(path)(SIGN_IN, { method: 'POST', body: 'code=secret' });
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
    request: { at: '2026-01-15T09:00:00.000Z', method: 'POST', url: SIGN_IN },
    response: { at: '2026-01-15T09:00:00.250Z', status: 200, body: '' },
  });
});

test('a request without a body is kept without one', async () => {
  const path = join(folder, 'exchanges.jsonl');
  await recorder(path)(API);
  expect(JSON.parse(await readFile(path, 'utf8'))).toHaveProperty('request', {
    at: '2026-01-15T09:00:00.000Z',
    method: 'GET',
    url: API,
  });
});

// Node.js up to 22.18 can lose the body of a request or an answer whose clone is collected.
test('each body is read once, and nothing is cloned', async () => {
  const bodies: string[] = [];
  const fetch = recordingFetch({
    path: join(folder, 'exchanges.jsonl'),
    signInUrls: [],
    fetch: async (input, init) => {
      bodies.push(await new Request(input, init).text());
      return Object.assign(
        new Response(null, { status: 204, headers: { 'x-page': '2' } }),
        {
          clone: () => {
            throw new Error('It was cloned.');
          },
        },
      );
    },
  });
  const response = await fetch(new Request(API, { method: 'PUT', body: 'x' }));
  expect(bodies).toEqual(['x']);
  expect([response.status, response.headers.get('x-page')]).toEqual([204, '2']);
});
