import { beforeAll, expect, test } from 'vitest';
import type { ObjectCapabilities } from '../../src/model/operations';
import { ok } from '../../src/model/result';
import type { Attachments } from '../../src/runtime/attachments';
import { faultsOf, map, records, warmUp } from '../fake/breaks';
import type { Break } from '../fake/breaks';
import { fullBooks } from '../fake/connectors';

beforeAll(warmUp);

const NO_TABLE: ObjectCapabilities = {
  operations: [],
  fields: {},
  createModes: [],
  modifiedSince: 'none',
  optimisticConcurrency: false,
};

/** The books, where the files of bills do something else. */
const files =
  (change: (part: Attachments) => Partial<Attachments>): Break =>
  ({ bills }) => {
    const part = bills.attachments;
    const attachments: Attachments = {
      list: async (id, query) => await part.list(id, query),
      all: id => part.all(id),
      download: async (id, file) => await part.download(id, file),
      add: async (id, file) => await part.add(id, file),
      remove: async (id, file) => await part.remove(id, file),
      ...change(part),
    };
    return { bills: records(bills, { attachments }) };
  };

/** Says nothing of the files of bills, which work all the same. */
const untold: Break = books => {
  const told = books.capabilities();
  const { attachments: _attachments, ...bill } = told.objects.bill ?? NO_TABLE;
  return {
    capabilities: () => ({ ...told, objects: { ...told.objects, bill } }),
  };
};

// Each break makes the files wrong in one way. The suite must find it.
test.each<readonly [string, Break, string]>([
  [
    'a file that is lost',
    files(part => ({ all: () => part.all('another') })),
    'bill.attachments.list: A file that was added is not listed.',
  ],
  [
    'a file that stays after it was removed',
    files(() => ({ remove: async () => await Promise.resolve(ok(undefined)) })),
    'bill.attachments.list: A file that was removed is still listed.',
  ],
  [
    'a file with other bytes',
    files(part => ({
      download: async (id, file) =>
        map(await part.download(id, file), one => ({ ...one, content: '' })),
    })),
    'bill.attachments.download: The file does not have the bytes that were added.',
  ],
  [
    'files that work and that nobody was told of',
    untold,
    'bill.attachments.list: It must give unsupported, and it works.',
  ],
])('finds %s', async (_name, change, fault) => {
  expect(await faultsOf(fullBooks, change)).toContain(fault);
});
