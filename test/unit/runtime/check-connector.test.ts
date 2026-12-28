import { describe, expect, it } from 'vitest';
import type {
  Adapter,
  AdapterEntry,
  Connector,
} from '../../../src/contract/connector';
import { AdapterId } from '../../../src/model/credentials';
import { createError } from '../../../src/model/errors';
import { listFields } from '../../../src/model/fields';
import type {
  FieldCapability,
  ObjectType,
} from '../../../src/model/operations';
import type { ConfigField } from '../../../src/model/options';
import { err, ok } from '../../../src/model/result';
import { checkConnector } from '../../../src/runtime/check-connector';
import { fakeAdapter, fakeConnector } from './fake-connector';

const refuse = async () => await Promise.resolve(err(createError('internal')));
const READ: FieldCapability = {
  read: true,
  create: 'unsupported',
  update: 'unsupported',
};

type Entry = AdapterEntry;

const entry = (type: ObjectType, change: Partial<Entry> = {}): Entry => ({
  fields: Object.fromEntries(listFields(type).map(name => [name, READ])),
  createModes: [],
  modifiedSince: 'none',
  optimisticConcurrency: false,
  ...change,
});

/** An adapter with a table of these records and reports. */
const adapter = (
  objects: Adapter['capabilities']['objects'],
  change: Partial<Adapter> = {},
  reports: Adapter['capabilities']['reports'] = {},
): Adapter => {
  const { capabilities } = fakeAdapter();
  return fakeAdapter({
    capabilities: { ...capabilities, objects, reports },
    ...change,
  });
};

const paths = (connector: Connector): readonly string[] =>
  checkConnector(connector, {}).map(({ path }) => path);
const pathsOf = (...adapters: readonly [Adapter, ...Adapter[]]) =>
  paths(fakeConnector({ adapters }));

const KEY: ConfigField = {
  key: 'key',
  label: 'Key',
  kind: 'text',
  required: true,
};
const LIST = { list: refuse };
const ACCRUAL = { basis: ['accrual'] } as const;

/** The faults of an aged report of payables that has no list of vendor credits and contacts. */
const payables = (
  absent: readonly ObjectType[],
  listed: { readonly anyDay?: boolean } = {},
) => {
  const objects = {
    bill: entry('bill'),
    bill_payment: entry('bill_payment'),
  };
  const one = adapter(
    objects,
    { objects: { bill: LIST, bill_payment: LIST } },
    { aged_payables: { ...ACCRUAL, ...listed } },
  );
  return pathsOf({
    ...one,
    capabilities: { ...one.capabilities, absent },
  });
};

describe('checkConnector', () => {
  it('finds nothing wrong with a sound connector', () => {
    const sound = adapter(
      {
        account: entry('account'),
        invoice: entry('invoice'),
        credit_note: entry('credit_note'),
        payment: entry('payment'),
        bill: entry('bill'),
        vendor_credit: entry('vendor_credit'),
        bill_payment: entry('bill_payment'),
        ledger_line: entry('ledger_line'),
        contact: entry('contact', { optimisticConcurrency: true }),
      },
      {
        ledger: LIST,
        objects: {
          account: LIST,
          invoice: LIST,
          credit_note: LIST,
          payment: LIST,
          bill: LIST,
          vendor_credit: LIST,
          bill_payment: LIST,
          contact: { ...LIST, update: refuse },
        },
      },
      {
        trial_balance: ACCRUAL,
        aged_receivables: ACCRUAL,
        aged_payables: ACCRUAL,
      },
    );
    expect(pathsOf(sound)).toEqual([]);
  });

  it('finds a wrong manifest', () => {
    expect(paths(fakeConnector({ manifest: { name: '' } }))).toEqual([
      'manifest.name',
    ]);
  });

  it('finds wrong settings', () => {
    const configFields: readonly ConfigField[] = [
      KEY,
      { ...KEY, label: '' },
      { ...KEY, key: 'region', kind: 'choice' },
      { ...KEY, key: 'plan', kind: 'choice', choices: [] },
    ];
    expect(paths({ ...fakeConnector({}), configFields })).toEqual([
      'configFields.1.label',
      'configFields.2.choices',
      'configFields.3.choices',
      'configFields.1.key',
    ]);
  });

  it('says why the connector refused the options', () => {
    const issues = [{ path: 'key', message: 'It is missing.' }];
    const connector: Connector = {
      ...fakeConnector({}),
      configure: () => err(createError('config_invalid', { issues })),
    };
    expect(checkConnector(connector, {})).toEqual([
      { path: 'options.key', message: 'It is missing.' },
    ]);
    const silent: Connector = {
      ...connector,
      configure: () => err(createError('config_invalid')),
    };
    expect(paths(silent)).toEqual(['options']);
  });

  it('finds a manifest and a sign-in that do not agree about the app', () => {
    const auth = { signInAsApp: refuse };
    const manifest = { appSignIn: true };
    expect(paths(fakeConnector({ manifest, auth }))).toEqual([]);
    expect(paths(fakeConnector({ auth }))).toEqual(['manifest.appSignIn']);
    expect(paths(fakeConnector({ manifest }))).toEqual(['manifest.appSignIn']);
  });

  it('finds webhooks that nothing reads, and a reader that has none', () => {
    const table = {
      fields: {},
      createModes: [],
      modifiedSince: 'none',
      optimisticConcurrency: false,
    } as const;
    const { capabilities } = fakeAdapter();
    const contact = { ...table, webhooks: true } as const;
    const listed = fakeAdapter({
      capabilities: { ...capabilities, objects: { contact } },
      objects: { contact: LIST },
    });
    const webhooks = { read: () => ok({ changes: [] }) };
    const sound = fakeConnector({ adapters: [listed], webhooks });
    expect(paths(sound)).not.toContain('webhooks');
    expect(pathsOf(listed)).toContain('webhooks');
    expect(paths(fakeConnector({ webhooks }))).toEqual(['webhooks']);
    const webhookSetup = {
      turnOn: async () => await Promise.resolve(ok(undefined)),
      turnOff: async () => await Promise.resolve(ok(undefined)),
      confirm: async () => await Promise.resolve(ok({ secret: 's' })),
    };
    expect(pathsOf({ ...listed, webhookSetup })).not.toContain(
      'adapters.0.webhookSetup',
    );
    expect(pathsOf(fakeAdapter({ webhookSetup }))).toContain(
      'adapters.0.webhookSetup',
    );
  });

  it('finds two adapters with one id', () => {
    const id = AdapterId.parse('v2');
    expect(pathsOf(fakeAdapter(), fakeAdapter({ id }), fakeAdapter())).toEqual([
      'adapters.2.id',
    ]);
  });

  it('finds files that are declared without handlers, or the other way', () => {
    const attachments = { list: refuse };
    const both = { ...LIST, attachments };
    const one = adapter(
      {
        account: entry('account', { attachments: {} }),
        item: entry('item'),
        contact: entry('contact', { attachments: {} }),
      },
      { objects: { account: LIST, item: both, contact: both } },
    );
    expect(pathsOf(one)).toEqual([
      'adapters.0.capabilities.objects.account.attachments',
      'adapters.0.capabilities.objects.item.attachments',
    ]);
  });

  it('finds handlers without a table, and a table without handlers', () => {
    const one = adapter(
      { account: entry('account'), item: entry('item') },
      { objects: { account: {}, contact: LIST }, ledger: LIST },
    );
    expect(pathsOf(one)).toEqual([
      'adapters.0.capabilities.objects.account',
      'adapters.0.capabilities.objects.contact',
      'adapters.0.capabilities.objects.item',
      'adapters.0.capabilities.objects.ledger_line',
    ]);
  });

  it('finds a field that is missing, and one that does not exist', () => {
    const { name, ...fields } = entry('account').fields;
    const account = entry('account', { fields: { ...fields, colour: READ } });
    expect(name).toBe(READ);
    expect(
      pathsOf(adapter({ account }, { objects: { account: LIST } })),
    ).toEqual([
      'adapters.0.capabilities.objects.account.fields.name',
      'adapters.0.capabilities.objects.account.fields.colour',
    ]);
  });

  it('finds a case that names a field that does not exist', () => {
    const cases = [
      { when: { status: 'active' }, fields: { name: READ } },
      { when: { colour: 'red' }, fields: { size: READ } },
    ];
    const account = entry('account', { cases });
    expect(
      pathsOf(adapter({ account }, { objects: { account: LIST } })),
    ).toEqual([
      'adapters.0.capabilities.objects.account.cases.1.when.colour',
      'adapters.0.capabilities.objects.account.cases.1.fields.size',
    ]);
  });

  it('finds a field that goes with one that is not beside it', () => {
    const { fields } = entry('invoice');
    const pair = { ...READ, excludes: ['lines.amount', 'memo'] };
    const invoice = entry('invoice', {
      fields: {
        ...fields,
        'lines.itemId': pair,
        memo: { ...READ, needs: ['size'] },
      },
    });
    expect(
      pathsOf(adapter({ invoice }, { objects: { invoice: LIST } })),
    ).toEqual([
      'adapters.0.capabilities.objects.invoice.fields.memo.needs.0',
      'adapters.0.capabilities.objects.invoice.fields.lines.itemId.excludes.1',
    ]);
  });

  it('finds a check of versions where nothing can be updated', () => {
    const account = entry('account', { optimisticConcurrency: true });
    expect(
      pathsOf(adapter({ account }, { objects: { account: LIST } })),
    ).toEqual([
      'adapters.0.capabilities.objects.account.optimisticConcurrency',
    ]);
  });

  it('finds a key for a create where nothing can be created', () => {
    const account = entry('account', { createKeySeconds: 360 });
    expect(
      pathsOf(adapter({ account }, { objects: { account: LIST } })),
    ).toEqual(['adapters.0.capabilities.objects.account.createKeySeconds']);
  });

  it('finds a report that nothing can make', () => {
    const reports = {
      balance_sheet: ACCRUAL,
      aged_receivables: ACCRUAL,
      aged_payables: ACCRUAL,
    };
    const objects = { account: entry('account'), bill: entry('bill') };
    const handlers = { account: LIST, bill: LIST };
    expect(pathsOf(adapter(objects, { objects: handlers }, reports))).toEqual([
      'adapters.0.capabilities.reports.balance_sheet',
      ...Array.from(
        { length: 4 },
        () => 'adapters.0.capabilities.reports.aged_receivables',
      ),
      ...Array.from(
        { length: 3 },
        () => 'adapters.0.capabilities.reports.aged_payables',
      ),
    ]);
  });

  it('makes an aged report without the credits that the system does not have, and needs the rest', () => {
    const report = 'adapters.0.capabilities.reports.aged_payables';
    expect(payables([])).toEqual([report, report]);
    expect(payables(['vendor_credit', 'contact'])).toEqual([report]);
    expect(payables(['vendor_credit', 'bill'])).toEqual([
      report,
      'adapters.0.capabilities.absent.1',
    ]);
  });

  it('needs the refunds for an aged report of a past day, unless the system has none', () => {
    const report = 'adapters.0.capabilities.reports.aged_payables';
    const past = { anyDay: true };
    expect(payables(['vendor_credit'], past)).toEqual([report, report]);
    expect(payables(['vendor_credit', 'vendor_refund'], past)).toEqual([
      report,
    ]);
  });

  it('needs only the chart for a report the vendor computes, and all payments for cash that it does not', () => {
    const objects = {
      account: entry('account'),
      ledger_line: entry('ledger_line'),
    };
    const reports = {
      balance_sheet: { basis: ['accrual', 'cash'] },
      trial_balance: { basis: ['cash'] },
    } as const;
    const vendor = adapter(
      objects,
      {
        objects: { account: LIST },
        ledger: LIST,
        reports: { balance_sheet: refuse },
      },
      reports,
    );
    const trial = 'adapters.0.capabilities.reports.trial_balance';
    expect(pathsOf(vendor)).toEqual(Array.from({ length: 8 }, () => trial));
    const without = {
      ...vendor,
      capabilities: {
        ...vendor.capabilities,
        absent: ['credit_note', 'vendor_credit', 'refund', 'vendor_refund'],
      },
    } as const;
    expect(pathsOf(without)).toEqual(Array.from({ length: 4 }, () => trial));
  });

  it('finds the cash basis on a report that core computes on accrual only', () => {
    const vendor = adapter(
      { account: entry('account'), ledger_line: entry('ledger_line') },
      { objects: { account: LIST }, ledger: LIST },
      { general_ledger: { basis: ['accrual', 'cash'] } },
    );
    expect(pathsOf(vendor)).toEqual([
      'adapters.0.capabilities.reports.general_ledger.basis.1',
    ]);
  });

  it('needs only the contact list for an aged report the vendor computes', () => {
    const reports = { aged_receivables: ACCRUAL, aged_payables: ACCRUAL };
    const vendor = adapter(
      { contact: entry('contact') },
      {
        objects: { contact: LIST },
        reports: { aged_receivables: refuse, aged_payables: refuse },
      },
      reports,
    );
    const noContacts = adapter(
      {},
      { reports: { aged_receivables: refuse } },
      { aged_receivables: ACCRUAL },
    );
    expect(pathsOf(vendor)).toEqual([]);
    expect(pathsOf(noContacts)).toEqual([
      'adapters.0.capabilities.reports.aged_receivables',
    ]);
  });

  it('finds a handler for a report that is not listed', () => {
    const objects = { account: entry('account') };
    const unlisted = adapter(objects, {
      objects: { account: LIST },
      reports: { profit_and_loss: refuse },
    });
    expect(pathsOf(unlisted)).toEqual(['adapters.0.reports.profit_and_loss']);
  });
});
