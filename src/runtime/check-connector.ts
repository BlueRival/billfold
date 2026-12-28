import { z } from 'zod';
import type { ConnectorAuth } from '../contract/auth';
import { ConnectorManifest } from '../contract/connector';
import type {
  Adapter,
  AdapterEntry,
  ConfiguredConnector,
  Connector,
} from '../contract/connector';
import type { AttachmentOperation } from '../model/attachments';
import { listFields } from '../model/fields';
import { ObjectType } from '../model/operations';
import { ConfigField } from '../model/options';
import type { Options } from '../model/options';
import { ReportKind } from '../model/reports';
import { fileOperationsOf, isNative, operationsOf } from './capabilities';
import type { Issue } from './enforce';

type Faults = readonly Issue[];
type Entry = AdapterEntry;

/** What core needs to make each report. */
const REPORT_NEEDS: Readonly<Record<ReportKind, readonly ObjectType[]>> = {
  trial_balance: ['account', 'ledger_line'],
  profit_and_loss: ['account', 'ledger_line'],
  balance_sheet: ['account', 'ledger_line'],
  general_ledger: ['account', 'ledger_line'],
  aged_receivables: ['invoice', 'credit_note', 'payment', 'contact'],
  aged_payables: ['bill', 'vendor_credit', 'bill_payment', 'contact'],
};

/** What an aged report of a past day needs too. */
const PAST_NEEDS: Readonly<Partial<Record<ReportKind, ObjectType>>> = {
  aged_receivables: 'refund',
  aged_payables: 'vendor_refund',
};

/** What a statement on the cash basis needs too, when core computes it. */
const CASH_NEEDS: readonly ObjectType[] = [
  'invoice',
  'credit_note',
  'payment',
  'refund',
  'bill',
  'vendor_credit',
  'bill_payment',
  'vendor_refund',
];

/** The reports that core can compute on the cash basis. */
const ON_CASH: readonly ReportKind[] = [
  'trial_balance',
  'profit_and_loss',
  'balance_sheet',
];

/** What a system can be without: core then makes the reports from the rest. */
const CAN_BE_ABSENT: readonly ObjectType[] = [
  'credit_note',
  'vendor_credit',
  'refund',
  'vendor_refund',
];

/** What core needs to lay out a report that the vendor computes. */
const NATIVE_NEEDS: Readonly<Record<ReportKind, readonly ObjectType[]>> = {
  trial_balance: ['account'],
  profit_and_loss: ['account'],
  balance_sheet: ['account'],
  general_ledger: ['account'],
  aged_receivables: ['contact'],
  aged_payables: ['contact'],
};

const within = (parent: string, faults: Faults): Faults =>
  faults.map(({ path, message }) => ({
    path: path === '' ? parent : `${parent}.${path}`,
    message,
  }));

function checkSchema<T>(schema: z.ZodType<T>, value: T): Faults {
  const issues = schema.safeParse(value).error?.issues ?? [];
  return issues.map(({ path, message }) => ({ path: path.join('.'), message }));
}

/** Finds each one whose name an earlier one has. */
function findRepeated(names: readonly string[], field: string): Faults {
  return names.flatMap((name, index) =>
    names.indexOf(name) === index
      ? []
      : [
          {
            path: `${String(index)}.${field}`,
            message: `An earlier one has "${name}" too.`,
          },
        ],
  );
}

function checkConfigField(field: ConfigField): Faults {
  const { kind, choices = [] } = field;
  const isEmpty = kind === 'choice' && choices.length === 0;
  return [
    ...checkSchema(ConfigField, field),
    ...(isEmpty
      ? [{ path: 'choices', message: 'There is nothing to choose from.' }]
      : []),
  ];
}

function checkFields(type: ObjectType, fields: Entry['fields']): Faults {
  const all = listFields(type);
  const missing = all.filter(name => fields[name] === undefined);
  const extra = Object.keys(fields).filter(name => !all.includes(name));
  return [
    ...missing.map(path => ({ path, message: 'This field is missing.' })),
    ...extra.map(path => ({ path, message: 'The record has no such field.' })),
  ];
}

const parentOf = (field: string): string =>
  field.slice(0, Math.max(field.lastIndexOf('.'), 0));

/** The paths of a field's list of others that are not fields beside it. */
function checkOthers(
  all: readonly string[],
  name: string,
  [kind, others]: readonly [string, readonly string[]],
): readonly string[] {
  return others.flatMap((other, index) =>
    all.includes(other) && parentOf(other) === parentOf(name)
      ? []
      : [`${name}.${kind}.${String(index)}`],
  );
}

/** Each field that another goes with, and that is not a field beside it. */
function checkPairs(type: ObjectType, fields: Entry['fields']): Faults {
  const all = listFields(type);
  return Object.entries(fields)
    .flatMap(([name, { excludes = [], needs = [] }]) => [
      ...checkOthers(all, name, ['excludes', excludes]),
      ...checkOthers(all, name, ['needs', needs]),
    ])
    .map(path => ({ path, message: 'It is not a field beside this one.' }));
}

/** The fields a case names that the record does not have. */
function checkCases(type: ObjectType, cases: Entry['cases']): Faults {
  const all = listFields(type);
  return (cases ?? []).flatMap(({ when, fields }, index) =>
    [
      ...Object.keys(when).map(name => `when.${name}`),
      ...Object.keys(fields).map(name => `fields.${name}`),
    ]
      .filter(path => !all.includes(path.slice(path.indexOf('.') + 1)))
      .map(path => ({
        path: `cases.${String(index)}.${path}`,
        message: 'The record has no such field.',
      })),
  );
}

/** The files of a record are declared when there is a handler for them, and only then. */
function checkFiles(
  { attachments }: Entry,
  operations: readonly AttachmentOperation[],
): Faults {
  const isDeclared = attachments !== undefined;
  const message = isDeclared
    ? 'It is declared, and has no handlers.'
    : 'It has handlers, and is not declared.';
  return isDeclared === operations.length > 0
    ? []
    : [{ path: 'attachments', message }];
}

function checkObject(adapter: Adapter, type: ObjectType): Faults {
  const entry = adapter.capabilities.objects[type];
  const operations = operationsOf(adapter, type);
  if (entry === undefined) {
    return operations.length === 0
      ? []
      : [{ path: '', message: 'It has handlers, and is not declared.' }];
  }
  if (operations.length === 0) {
    return [{ path: '', message: 'It is declared, and has no handlers.' }];
  }
  const isUnused =
    entry.optimisticConcurrency && !operations.includes('update');
  const isUnusedKey =
    entry.createKeySeconds !== undefined && !operations.includes('create');
  return [
    ...within('fields', checkFields(type, entry.fields)),
    ...within('fields', checkPairs(type, entry.fields)),
    ...checkCases(type, entry.cases),
    ...checkFiles(entry, fileOperationsOf(adapter, type)),
    ...(isUnused
      ? [{ path: 'optimisticConcurrency', message: 'There is no update.' }]
      : []),
    ...(isUnusedKey
      ? [{ path: 'createKeySeconds', message: 'There is no create.' }]
      : []),
  ];
}

/** What a report that core computes needs for past days, or for the cash basis. */
function moreNeeds(
  { reports }: Adapter['capabilities'],
  kind: ReportKind,
): readonly ObjectType[] {
  const refund = PAST_NEEDS[kind];
  if (refund !== undefined) {
    return reports[kind]?.anyDay === true ? [refund] : [];
  }
  const isCash = reports[kind]?.basis.includes('cash') === true;
  return ON_CASH.includes(kind) && isCash ? CASH_NEEDS : [];
}

/** The types of record whose lists a report is made from. */
function needsOf(adapter: Adapter, kind: ReportKind): readonly ObjectType[] {
  const { capabilities } = adapter;
  const { absent = [] } = capabilities;
  return isNative(adapter, kind)
    ? NATIVE_NEEDS[kind]
    : [...REPORT_NEEDS[kind], ...moreNeeds(capabilities, kind)].filter(
        type => !(absent.includes(type) && CAN_BE_ABSENT.includes(type)),
      );
}

function checkReport(adapter: Adapter, kind: ReportKind): Faults {
  const listed = adapter.capabilities.reports[kind];
  if (listed === undefined) {
    return [];
  }
  const native = isNative(adapter, kind);
  const computedOnly = listed.basis.flatMap((basis, index) =>
    native || basis === 'accrual' || ON_CASH.includes(kind)
      ? []
      : [
          {
            path: `basis.${String(index)}`,
            message: `Core computes this report only on "accrual".`,
          },
        ],
  );
  return [
    ...needsOf(adapter, kind)
      .filter(type => !operationsOf(adapter, type).includes('list'))
      .map(type => ({ path: '', message: `It needs a list of "${type}".` })),
    ...computedOnly,
  ];
}

/** Finds each type that the system is said not to have, and that is declared. */
const checkAbsent = ({
  absent = [],
  objects,
}: Adapter['capabilities']): Faults =>
  absent.flatMap((type, index) =>
    objects[type] === undefined
      ? []
      : [
          {
            path: `absent.${String(index)}`,
            message: `"${type}" is in "objects" too.`,
          },
        ],
  );

/** Finds each handler for a report that the adapter does not list. */
function checkHandlers(adapter: Adapter): Faults {
  return Object.keys(adapter.reports ?? {})
    .filter(kind => !(kind in adapter.capabilities.reports))
    .map(kind => ({
      path: `reports.${kind}`,
      message: 'There is a handler for a report that is not listed.',
    }));
}

function checkAdapter(adapter: Adapter): Faults {
  return [
    ...within('capabilities', [
      ...ObjectType.options.flatMap(type =>
        within(`objects.${type}`, checkObject(adapter, type)),
      ),
      ...ReportKind.options.flatMap(kind =>
        within(`reports.${kind}`, checkReport(adapter, kind)),
      ),
      ...checkAbsent(adapter.capabilities),
    ]),
    ...checkHandlers(adapter),
    ...checkSetup(adapter),
  ];
}

/** An adapter that turns webhooks on needs a type of record that has them. */
const checkSetup = ({ capabilities, webhookSetup }: Adapter): Faults =>
  webhookSetup === undefined ||
  Object.values(capabilities.objects).some(one => one.webhooks === true)
    ? []
    : [{ path: 'webhookSetup', message: 'No type of record has webhooks.' }];

/** The manifest and the sign-in must agree on whether the app can sign in on its own. */
function checkAppSignIn(
  { appSignIn = false }: ConnectorManifest,
  auth: ConnectorAuth,
): Faults {
  const has = auth.signInAsApp !== undefined;
  const message = has
    ? 'There is a "signInAsApp", and the manifest does not say so.'
    : 'There is no "signInAsApp".';
  return has === appSignIn ? [] : [{ path: 'manifest.appSignIn', message }];
}

/** There is a reader of webhooks when a type of record has them, and only then. */
function checkWebhooks({ adapters, webhooks }: ConfiguredConnector): Faults {
  const isListed = adapters.some(({ capabilities }) =>
    Object.values(capabilities.objects).some(one => one.webhooks === true),
  );
  const message = isListed
    ? 'A type of record has webhooks, and nothing reads them.'
    : 'No type of record has webhooks.';
  return isListed === (webhooks !== undefined)
    ? []
    : [{ path: 'webhooks', message }];
}

function checkConfigured(connector: Connector, options: Options): Faults {
  const configured = connector.configure(options);
  if (!configured.ok) {
    const { issues, message } = configured.error;
    return within('options', issues ?? [{ path: '', message }]);
  }
  const { adapters, auth } = configured.value;
  const ids = adapters.map(({ id }) => id);
  return [
    ...checkAppSignIn(connector.manifest, auth),
    ...checkWebhooks(configured.value),
    ...within('adapters', [
      ...findRepeated(ids, 'id'),
      ...adapters.flatMap((one, index) =>
        within(String(index), checkAdapter(one)),
      ),
    ]),
  ];
}

/** Finds every fault in what a connector says of itself. It sends nothing. */
export function checkConnector(connector: Connector, options: Options): Faults {
  const { manifest, configFields } = connector;
  const keys = configFields.map(({ key }) => key);
  return [
    ...within('manifest', checkSchema(ConnectorManifest, manifest)),
    ...within('configFields', [
      ...configFields.flatMap((field, index) =>
        within(String(index), checkConfigField(field)),
      ),
      ...findRepeated(keys, 'key'),
    ]),
    ...checkConfigured(connector, options),
  ];
}
