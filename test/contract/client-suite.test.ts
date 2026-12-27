import { beforeAll, expect, test } from 'vitest';
import {
  allocatedPayments,
  fullBooks,
  rolesFromDocuments,
  smallBooks,
  uncountedItems,
} from '../fake/connectors';
import { faultsOf, map, records, warmUp } from '../fake/breaks';
import { createError } from '../../src/model/errors';
import { err } from '../../src/model/result';
import { runClientSuite } from '../../src/testkit/client/suite';

beforeAll(warmUp);

test.each([
  ['very little', smallBooks],
  ['everything', fullBooks],
  ['everything but give a contact a role', rolesFromDocuments],
  ['everything but take a payment that pays nothing', allocatedPayments],
  ['everything but write an item that is counted', uncountedItems],
])('a connector that can do %s has no faults', async (_, make) => {
  expect(await faultsOf(make)).toEqual([]);
});

const general = <T extends { appliesTo?: readonly string[] }>({
  appliesTo: _appliesTo,
  ...rate
}: T) => rate;

test('tax rates that do not say what they are for are used for both', async () => {
  const faults = await faultsOf(fullBooks, ({ taxRates }) => ({
    taxRates: records(taxRates, {
      all: async function* all(query) {
        for await (const rate of taxRates.all(query)) {
          yield map(rate, general);
        }
      },
      get: async id => map(await taxRates.get(id), general),
    }),
  }));
  expect(faults).toEqual([]);
});

// A company can have the setting that settles open invoices with a new credit note.
test('a payment is for a document that nothing has settled in the meantime', async () => {
  const faults = await faultsOf(
    fullBooks,
    ({ creditNotes, invoices, payments }) => ({
      creditNotes: records(creditNotes, {
        create: async (input, options) => {
          const answer = await creditNotes.create(input, options);
          for await (const one of invoices.all()) {
            if (one.ok && one.value.status === 'open') {
              const {
                contactId,
                currency,
                id: documentId,
                balance,
              } = one.value;
              await payments.create({
                contactId,
                currency,
                date: one.value.issueDate,
                amount: balance,
                allocations: [
                  { documentType: 'invoice', documentId, amount: balance },
                ],
              });
            }
          }
          return answer;
        },
      }),
    }),
  );
  expect(faults).toEqual([]);
});

test('an invoice that cannot be created is a fault, and the run goes on', async () => {
  const faults = await faultsOf(fullBooks, ({ invoices }) => ({
    invoices: records(invoices, {
      create: async () => await Promise.resolve(err(createError('rejected'))),
    }),
  }));
  expect(faults).toContain(
    'invoice.create: It must work, and it gives rejected.',
  );
});

/** Every rate that charges something for purchases, and the other one for sales. */
const split = <T extends { ratePercent: string }>(rate: T) => ({
  ...rate,
  appliesTo: [
    Number(rate.ratePercent) > 0 ? ('purchases' as const) : ('sales' as const),
  ],
});

test('an account gets a tax rate that fits its type, or none', async () => {
  const rates = new Map<string, Set<string>>();
  const faults = await faultsOf(fullBooks, ({ accounts, taxRates }) => ({
    taxRates: records(taxRates, {
      all: async function* all(query) {
        for await (const rate of taxRates.all(query)) {
          yield map(rate, split);
        }
      },
      get: async id => map(await taxRates.get(id), split),
      create: async (input, options) =>
        map(await taxRates.create(input, options), split),
      update: async (id, changes, options) =>
        map(await taxRates.update(id, changes, options), split),
    }),
    accounts: records(accounts, {
      create: async (input, options) => {
        const { taxRateId } = input;
        const rate =
          taxRateId === undefined ? undefined : await taxRates.get(taxRateId);
        const name = rate?.ok === true ? rate.value.name : 'none';
        rates.set(
          input.type,
          new Set([...(rates.get(input.type) ?? []), name]),
        );
        return await accounts.create(input, options);
      },
    }),
  }));
  expect(faults).toEqual([]);
  expect(rates.get('income')).toEqual(new Set(['Exempt']));
  expect(rates.get('expense')).not.toContain('Exempt');
  expect(rates.get('bank')).toEqual(new Set(['none']));
});

// Many systems let only some accounts have sub-accounts, and a client cannot tell which.
test('accounts are put only under an account that the suite made', async () => {
  const made = new Set<string>();
  const parents: string[] = [];
  const faults = await faultsOf(fullBooks, ({ accounts }) => ({
    accounts: records(accounts, {
      create: async (input, options) => {
        const parent = input.parentId;
        if (parent !== undefined && !made.has(parent)) {
          return err(createError('rejected'));
        }
        parents.push(...(parent === undefined ? [] : [parent]));
        const answer = await accounts.create(input, options);
        made.add(answer.ok ? answer.value.id : '');
        return answer;
      },
    }),
  }));
  expect([faults, parents.length > 0]).toEqual([[], true]);
});

test('a run leaves nothing that it made in use', async () => {
  const { clock, host, server } = fullBooks();
  const open = async () => await host.open();
  const issues = await clock.run(runClientSuite({ open }));
  const left = server.books.all
    .filter(
      ({ fields: { name } }) =>
        typeof name === 'string' && name.startsWith('Billfold test'),
    )
    .map(({ type, state }) => `${type} ${state}`);
  expect([issues, left.length > 0]).toEqual([[], true]);
  expect(new Set(left)).toEqual(
    new Set([
      'account archived',
      'contact archived',
      'item archived',
      'tax_rate archived',
      'tracking_category archived',
      'tracking_option archived',
    ]),
  );
});

// A run archives what it made, and a system refuses a name that an archived record still holds.
test('a second run finds nothing wrong where the first found nothing', async () => {
  const { clock, host } = fullBooks();
  const open = async () => await host.open();
  await clock.run(runClientSuite({ open }));
  expect(await clock.run(runClientSuite({ open }))).toEqual([]);
});
