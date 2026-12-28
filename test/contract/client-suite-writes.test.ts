import { beforeAll, expect, test } from 'vitest';
import { createError } from '../../src/model/errors';
import { BillCreate } from '../../src/model/documents';
import { CurrencyCode } from '../../src/model/primitives';
import type { ReadOf, RecordType } from '../../src/model/objects';
import { err, ok } from '../../src/model/result';
import type { Records } from '../../src/runtime/records';
import { allocatedOnCreate, fullBooks } from '../fake/connectors';
import {
  faultsOf,
  records,
  map,
  say,
  failed,
  untimed,
  warmUp,
} from '../fake/breaks';
import type { Break } from '../fake/breaks';

beforeAll(warmUp);

/** The answers to writes, as a system gives them that keeps no time. */
const strip = <K extends RecordType>(
  part: Records<K>,
  to: (record: ReadOf<K>) => ReadOf<K>,
): Records<K> =>
  records(part, {
    create: async (input, options) =>
      map(await part.create(input, options), to),
    update: async (id, changes, options) =>
      map(await part.update(id, changes, options), to),
  });

const inUse = err(createError('rejected', { reason: 'record_in_use' }));

// Each break makes the books wrong in one way. The suite must find it.
test.each<readonly [string, Break, string]>([
  [
    'a field that is lost when it is written',
    ({ invoices }) => ({
      invoices: records(invoices, {
        create: async input =>
          map(await invoices.create(input), one => ({ ...one, memo: '' })),
      }),
    }),
    'invoice.create.memo: It was written as "Memo 1-',
  ],
  [
    'a record that reads back in another way',
    ({ contacts }) => ({
      contacts: records(contacts, {
        get: async id =>
          map(await contacts.get(id), one => ({ ...one, phone: '1' })),
      }),
    }),
    'contact.get.phone: It was written as',
  ],
  [
    'an update that does nothing',
    ({ contacts }) => ({
      contacts: records(contacts, {
        update: async id => await contacts.get(id),
      }),
    }),
    'contact.update.taxNumber: It was written as',
  ],
  [
    'a draft that is not posted by an update',
    ({ bills }) => ({
      bills: records(bills, {
        update: async (id, { post: _post, ...changes }, options) =>
          await bills.update(id, changes, options),
      }),
    }),
    'bill.update.status: It was written as posted and its status is draft.',
  ],
  [
    'an old version that is not refused',
    ({ items }) => ({
      items: records(items, {
        update: async (id, changes) => await items.update(id, changes),
      }),
    }),
    'item.update.expectedVersion: It must give conflict, and it works.',
  ],
  [
    'a status that is not written',
    ({ estimates }) => ({
      estimates: records(estimates, {
        update: async (id, { status, ...changes }, options) =>
          await estimates.update(
            id,
            status === undefined || status === 'declined'
              ? changes
              : { ...changes, status },
            options,
          ),
      }),
    }),
    'estimate.update.status: It was written as declined and reads back as accepted.',
  ],
  [
    'an order that cannot be opened again',
    ({ purchaseOrders }) => ({
      purchaseOrders: records(purchaseOrders, {
        update: async (id, changes, options) =>
          changes.status === 'open'
            ? await failed()
            : await purchaseOrders.update(id, changes, options),
      }),
    }),
    'purchase_order.update.status: It must work, and it gives unavailable.',
  ],
  [
    'an archive that does nothing',
    ({ accounts }) => ({
      accounts: records(accounts, {
        update: async (id, { status: _status, ...changes }, options) =>
          await accounts.update(id, changes, options),
      }),
    }),
    'account.archive.status: The status must be archived.',
  ],
  [
    'a record that cannot be archived',
    ({ contacts }) => ({
      contacts: records(contacts, {
        update: async (id, changes, options) =>
          changes.status === undefined
            ? await contacts.update(id, changes, options)
            : await failed(),
      }),
    }),
    'contact.archive: It must work, and it gives unavailable.',
  ],
  [
    'a void that does nothing',
    ({ payments }) => ({
      payments: records(payments, {
        void: async id => await payments.get(id),
      }),
    }),
    'payment.void.status: The status must be void.',
  ],
  [
    'a delete that does nothing',
    ({ items }) => ({
      items: records(items, {
        delete: async () => await Promise.resolve(ok(undefined)),
      }),
    }),
    'item.delete: It must give not_found, and it works.',
  ],
  [
    'a deleted record that is not listed as one',
    ({ items }) => ({
      items: records(items, {
        listDeleted: async () => await Promise.resolve(ok({ items: [] })),
      }),
    }),
    'item.list_deleted: A record that was deleted is not listed.',
  ],
  [
    'a list of deleted records that fails',
    ({ items }) => ({
      items: records(items, { listDeleted: failed }),
    }),
    'item.list_deleted: It must work, and it gives unavailable.',
  ],
  [
    'changes that cannot be checked',
    say('item', ({ operations }) => ({
      operations: operations.filter(one => one !== 'create'),
    })),
    'item.delete: It cannot be checked, because nothing can be created.',
  ],
  [
    'a company that has nothing to put in a field',
    ({ taxRates }) => ({
      taxRates: records(taxRates, {
        all: () => taxRates.all({ modifiedSince: '2030-01-01T00:00:00Z' }),
        create: async () => await Promise.resolve(err(createError('rejected'))),
      }),
    }),
    'invoice.create.lines.taxRateId: It was never written. The company has nothing to put here.',
  ],
  [
    'a record that cannot be created',
    ({ payments }) => ({ payments: records(payments, { create: failed }) }),
    'payment.create: It must work, and it gives unavailable.',
  ],
  [
    'a record that cannot be changed',
    ({ items }) => ({ items: records(items, { update: failed }) }),
    'item.update: It must work, and it gives unavailable.',
  ],
  [
    'a refusal to change a record that is not in use',
    ({ items }) => ({
      items: records(items, {
        update: async () => await Promise.resolve(inUse),
      }),
    }),
    'item.update: It must work, and it gives rejected.',
  ],
  [
    'a type of which no record can be changed',
    ({ creditNotes }) => ({
      creditNotes: records(creditNotes, {
        update: async () => await Promise.resolve(inUse),
      }),
    }),
    'credit_note.update: Every record was refused as in use, so no update was checked.',
  ],
  [
    'a record that cannot be deleted',
    ({ items }) => ({ items: records(items, { delete: failed }) }),
    'item.delete: It must work, and it gives unavailable.',
  ],
  [
    'an error that names a field',
    ({ items }) => ({
      items: records(items, {
        create: async () =>
          await Promise.resolve(
            err(
              createError('rejected', {
                issues: [{ path: 'lines.0.amount', message: 'No.' }],
              }),
            ),
          ),
      }),
    }),
    'item.create: It must work, and it gives rejected for lines.amount.',
  ],
  [
    'deleted records without a time',
    ({
      accounts,
      contacts,
      items,
      taxRates,
      trackingCategories,
      trackingOptions,
    }) => ({
      trackingCategories: strip(trackingCategories, untimed),
      trackingOptions: strip(trackingOptions, untimed),
      accounts: strip(accounts, untimed),
      contacts: strip(contacts, untimed),
      items: strip(items, untimed),
      taxRates: strip(taxRates, untimed),
    }),
    'item.list_deleted: The records have no time to list the deleted ones by.',
  ],
  [
    'a void and a delete that no sample can be made for',
    say('invoice', ({ fields }) => ({
      fields: {
        ...fields,
        taxMode: {
          read: true,
          create: 'required',
          update: 'optional',
          values: [],
        },
      },
    })),
    'invoice.void: It cannot be checked, because nothing can be created.',
  ],
  [
    'a home currency that has no amounts',
    ({ company }) => ({
      company: {
        get: async () =>
          map(await company.get(), one => ({
            ...one,
            homeCurrency: CurrencyCode.parse('XXX'),
          })),
      },
    }),
    'credit_note.create.allocations: It was never written.',
  ],
])('finds %s', async (_, change, fault) => {
  const faults = await faultsOf(fullBooks, change);
  expect(
    faults.filter(one => one.startsWith(fault)),
    faults.join('\n'),
  ).not.toEqual([]);
});

const untimedNewItems: Break = ({ items }) => ({
  items: records(items, {
    create: async (input, options) =>
      map(await items.create(input, options), untimed),
  }),
});

test('takes the time of another record where one has none', async () => {
  expect(await faultsOf(fullBooks, untimedNewItems)).toEqual([]);
});

const pagedDeletions: Break = ({ items }) => ({
  items: records(items, {
    listDeleted: async query =>
      query.cursor === undefined
        ? ok({ items: [], nextCursor: 'next' })
        : await items.listDeleted({ since: query.since }),
  }),
});

test('finds a deleted record on a later page', async () => {
  expect(await faultsOf(fullBooks, pagedDeletions)).toEqual([]);
});

/** Refuses every line of a bill whose account is one of these. */
const keepsFor =
  (isKept: (accountId: string) => boolean): Break =>
  ({ bills }) => ({
    bills: records(bills, {
      create: async (input, options) => {
        const lines = BillCreate.safeParse(input).data?.lines ?? [];
        const issues = lines.flatMap(({ accountId }, index) =>
          accountId !== undefined && isKept(accountId)
            ? [{ path: `lines.${String(index)}.accountId`, message: 'Kept.' }]
            : [],
        );
        const reason = 'account_not_allowed';
        return issues.length === 0
          ? await bills.create(input, options)
          : err(createError('rejected', { reason, issues }));
      },
    }),
  });

test('takes another account where the system keeps one for itself', async () => {
  const kept = new Set<string>();
  const first = keepsFor(accountId => {
    if (kept.size === 0) {
      kept.add(accountId);
    }
    return kept.has(accountId);
  });
  expect(await faultsOf(fullBooks, first)).toEqual([]);
  expect(kept.size).toBe(1);
});

test('finds a refusal of an account that does not say which one', async () => {
  const reason = 'account_not_allowed';
  const unnamed: Break = ({ bills }) => ({
    bills: records(bills, {
      create: async () =>
        await Promise.resolve(err(createError('rejected', { reason }))),
    }),
  });
  expect(await faultsOf(fullBooks, unnamed)).toContain(
    'bill.create: It must work, and it gives rejected.',
  );
});

test('finds a system that refuses every account', async () => {
  const faults = await faultsOf(
    fullBooks,
    keepsFor(() => true),
  );
  expect(faults.join()).toContain('bill.create.lines.accountId: It was never');
});

test('takes a refusal to archive a record in use as a right answer', async () => {
  const faults = await faultsOf(fullBooks, ({ contacts }) => ({
    contacts: records(contacts, {
      update: async (id, changes, options) =>
        changes.status === undefined
          ? await contacts.update(id, changes, options)
          : await Promise.resolve(inUse),
    }),
  }));
  expect(faults).toEqual([]);
});

test('takes a refusal to change a record that has been used as a right answer', async () => {
  // A system that locks a credit once it is used, and so lets its allocations be written only on create.
  const faults = await faultsOf(allocatedOnCreate, books => ({
    creditNotes: records(books.creditNotes, {
      update: async (id, changes, options) => {
        const there = await books.creditNotes.get(id);
        return there.ok && there.value.allocations.length > 0
          ? inUse
          : await books.creditNotes.update(id, changes, options);
      },
    }),
  }));
  expect(faults).toEqual([]);
});

test('voids a credit that nothing uses, so a system that locks used credits passes', async () => {
  // A system that refuses to void a credit once it is allocated to a document.
  const faults = await faultsOf(fullBooks, books => ({
    creditNotes: records(books.creditNotes, {
      void: async (id, options) => {
        const there = await books.creditNotes.get(id);
        return there.ok && there.value.allocations.length > 0
          ? inUse
          : await books.creditNotes.void(id, options);
      },
    }),
    vendorCredits: records(books.vendorCredits, {
      void: async (id, options) => {
        const there = await books.vendorCredits.get(id);
        return there.ok && there.value.allocations.length > 0
          ? inUse
          : await books.vendorCredits.void(id, options);
      },
    }),
  }));
  expect(faults).toEqual([]);
});

test('takes a refusal to archive what was never used', async () => {
  const unused = err(createError('rejected', { reason: 'record_unused' }));
  const faults = await faultsOf(fullBooks, ({ trackingOptions }) => ({
    trackingOptions: records(trackingOptions, {
      update: async (id, changes, options) =>
        changes.status === 'archived'
          ? await Promise.resolve(unused)
          : await trackingOptions.update(id, changes, options),
    }),
  }));
  expect(faults).toEqual([]);
});

test('it finds a key that makes a second record, and one that does not work', async () => {
  const forgetful: Break = ({ contacts, items }) => ({
    contacts: records(contacts, {
      create: async (input, { key } = {}) => {
        const name = key === undefined ? input.name : `${input.name} again`;
        const isSecond = key !== undefined && names.has(name);
        names.add(name);
        return await contacts.create({
          ...input,
          name: isSecond ? `${name} 2` : name,
        });
      },
    }),
    items: records(items, {
      create: async (input, options = {}) =>
        options.key === undefined
          ? await items.create(input)
          : err(createError('internal')),
    }),
  });
  const names = new Set<string>();
  expect(await faultsOf(fullBooks, forgetful)).toStrictEqual([
    'contact.create.key: The same key made a second record.',
    'item.create.key: It must work, and it gives internal.',
    'item.create.key: It must work, and it gives internal.',
  ]);
});

// The first payment lowered what the document owes, so a connector that looks at that refuses.
test('it finds a payment or a credit that is refused when it is sent again', async () => {
  const seen = new Set<string>();
  const isLate = (key: string | undefined, amount: number) => {
    const isSeen = key !== undefined && seen.has(key);
    seen.add(key ?? '');
    return isSeen && amount > 1;
  };
  const tooMuch = err(createError('rejected', { reason: 'over_allocated' }));
  const looking: Break = ({ payments, creditNotes }) => ({
    payments: records(payments, {
      create: async (input, options) =>
        isLate(options?.key, input.amount)
          ? tooMuch
          : await payments.create(input, options),
    }),
    creditNotes: records(creditNotes, {
      create: async (input, options) =>
        isLate(options?.key, input.allocations?.[0]?.amount ?? 0)
          ? tooMuch
          : await creditNotes.create(input, options),
    }),
  });
  expect(new Set(await faultsOf(fullBooks, looking))).toEqual(
    new Set([
      'payment.create.key: It must work, and it gives rejected.',
      'credit_note.create.key: It must work, and it gives rejected.',
    ]),
  );
});

test('it says so when nothing can be written to try a key with', async () => {
  const wrong: Break = say('journal_entry', table => ({
    ...table,
    createModes: [],
  }));
  expect(await faultsOf(fullBooks, wrong)).toContain(
    'journal_entry.create.key: It cannot be checked, because nothing can be created.',
  );
});

test('it names an account on every line where no line can name an item', async () => {
  const lines: object[] = [];
  const looking: Break = books => ({
    ...say('bill', ({ fields }) => ({
      fields: {
        ...fields,
        'lines.itemId': {
          read: true,
          create: 'unsupported',
          update: 'unsupported',
        },
      },
    }))(books),
    bills: records(books.bills, {
      create: async (input, options) => {
        lines.push(...(BillCreate.safeParse(input).data?.lines ?? []));
        return await books.bills.create(input, options);
      },
    }),
  });
  await faultsOf(fullBooks, looking);
  // The suite also tries an item once, which such a connection refuses.
  const written = lines.filter(line => !('itemId' in line));
  expect(written.length).toBeGreaterThan(1);
  expect(written.filter(line => !('accountId' in line))).toEqual([]);
});
