import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mockFetch } from '../../src/testkit/fetch';
import { openLive } from '../../src/testkit/live/open';
import { signInLive } from '../../src/testkit/live/sign-in';
import { fullBooks } from '../fake/connectors';
import type { FakeSystem } from '../fake/connectors';
import { unwrap } from '../fake/host';

const question = vi.hoisted(() => vi.fn<(text: string) => Promise<string>>());
vi.mock('node:readline/promises', () => ({
  createInterface: () => ({ question, close: () => undefined }),
}));

const DAY_MS = 86_400_000;
const redirectUri = 'https://host.test/callback';

let folder = '';
let credentialsFile = '';

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'live-'));
  credentialsFile = join(folder, 'credentials.txt');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(folder, { recursive: true });
});

/** Where the browser of a person who accepts ends. */
const accept = (url: string): string => {
  const state = new URL(url).searchParams.get('state') ?? '';
  return `${redirectUri}?code=code-1&state=${state}`;
};

async function signIn({ target }: FakeSystem): Promise<string> {
  const [company] = await signInLive({
    ...target,
    redirectUri,
    credentialsFile,
    ask: async url => await Promise.resolve(`${accept(url)}\n`),
  });
  return company?.companyId ?? '';
}

test('a sign-in leaves a file that opens the company', async () => {
  const system = fullBooks();
  const companyId = await signIn(system);
  const books = await openLive({
    ...system.target,
    companyId,
    credentialsFile,
  });
  expect(unwrap(await books.accounts.list()).items).not.toEqual([]);
});

test('the terminal asks for the address when nothing else does', async () => {
  question.mockImplementation(async text => {
    const url = text.split('\n').find(line => line.startsWith('https:'));
    return await Promise.resolve(accept(url ?? ''));
  });
  const companies = await signInLive({
    ...fullBooks().target,
    redirectUri,
    credentialsFile,
  });
  expect(companies).toHaveLength(1);
});

test('a refresh writes the file again, and the next run opens with it', async () => {
  const system = fullBooks();
  const companyId = await signIn(system);
  const before = await readFile(credentialsFile, 'utf8');
  await system.clock.advance(DAY_MS);
  const setup = { ...system.target, companyId, credentialsFile };
  unwrap(await (await openLive(setup)).accounts.list());
  expect(await readFile(credentialsFile, 'utf8')).not.toBe(before);
  unwrap(await (await openLive(setup)).accounts.list());
});

test('a connection uses what another one saved in the file', async () => {
  const system = fullBooks();
  const companyId = await signIn(system);
  const setup = { ...system.target, companyId, credentialsFile };
  const [one, other] = [await openLive(setup), await openLive(setup)];
  await system.clock.advance(DAY_MS);
  unwrap(await one.accounts.list());
  const refreshed = await readFile(credentialsFile, 'utf8');
  unwrap(await other.accounts.list());
  expect(await readFile(credentialsFile, 'utf8')).toBe(refreshed);
});

test('a recording holds the requests and no token', async () => {
  const system = fullBooks();
  const companyId = await signIn(system);
  await system.clock.advance(DAY_MS);
  const path = join(folder, 'exchanges.jsonl');
  const books = await openLive({
    ...system.target,
    companyId,
    credentialsFile,
    record: { path, signInUrls: ['https://api.full-books.test/oauth'] },
  });
  unwrap(await books.accounts.list());
  const text = await readFile(path, 'utf8');
  expect(text).toContain('/account?');
  expect(text).not.toMatch(/access|refresh-/u);
});

test('what core logs is printed, without the requests that were answered', async () => {
  const print = vi.spyOn(console, 'error').mockReturnValue();
  const system = fullBooks();
  const companyId = await signIn(system);
  const { logger: _logger, ...target } = system.target;
  const setup = { ...target, companyId, credentialsFile };
  await openLive(setup);
  expect(print).not.toHaveBeenCalled();
  await system.clock.advance(DAY_MS);
  const fetch = mockFetch(() => ({ body: {} })).fetch;
  await expect(openLive({ ...setup, fetch })).rejects.toThrow(
    'The company cannot be opened: ',
  );
  expect(print).toHaveBeenCalledWith('response_invalid', expect.anything());
});

test('wrong options and a wrong file say what failed', async () => {
  const system = fullBooks();
  await expect(
    signInLive({
      ...system.target,
      options: {},
      redirectUri,
      credentialsFile,
    }),
  ).rejects.toThrow('The sign-in failed: ');
  await writeFile(credentialsFile, 'something else');
  await expect(
    openLive({ ...system.target, companyId: '1', credentialsFile }),
  ).rejects.toThrow('The company cannot be opened: auth_required.');
});
