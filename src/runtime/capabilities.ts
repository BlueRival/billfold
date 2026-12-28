import type { Adapter, AdapterEntry } from '../contract/connector';
import type { AttachmentHandler, ObjectHandler } from '../contract/handlers';
import { AttachmentOperation } from '../model/attachments';
import { ObjectType, Operation } from '../model/operations';
import type { Capabilities, ObjectCapabilities } from '../model/operations';
import type { Access } from '../model/options';
import { ReportKind } from '../model/reports';
import { NativeReportKind } from '../contract/native-reports';

type Handler = ObjectHandler<never, never, never>;

/** The method of a handler that does each operation. */
export const METHODS = {
  list: 'list',
  get: 'get',
  create: 'create',
  update: 'update',
  void: 'void',
  delete: 'delete',
  list_deleted: 'listDeleted',
} as const satisfies Readonly<Record<Operation, keyof Handler>>;

const READS: readonly Operation[] = ['list', 'get', 'list_deleted'];
const FILE_READS: readonly AttachmentOperation[] = ['list', 'download'];

/** The operations that an adapter has a handler for. */
export function operationsOf(
  { ledger, objects }: Adapter,
  type: ObjectType,
): readonly Operation[] {
  if (type === 'ledger_line') {
    return ledger === undefined ? [] : ['list'];
  }
  const handler = objects[type];
  return handler === undefined
    ? []
    : Operation.options.filter(one => handler[METHODS[one]] !== undefined);
}

/** What an adapter can do with the files of a type of record. */
export function fileOperationsOf(
  { objects }: Adapter,
  type: ObjectType,
): readonly AttachmentOperation[] {
  const handler: AttachmentHandler =
    (type === 'ledger_line' ? undefined : objects[type]?.attachments) ?? {};
  return AttachmentOperation.options.filter(one => handler[one] !== undefined);
}

/** An operation on a record, or on its files, as calls and logs name it. */
export type AnyOperation = Operation | `attachments.${AttachmentOperation}`;

/** Every operation that a table lists, those on files too. */
export const everyOperation = ({
  operations,
  attachments,
}: ObjectCapabilities): readonly AnyOperation[] => [
  ...operations,
  ...(attachments?.operations ?? []).map(one => `attachments.${one}` as const),
];

type Entries = Readonly<Partial<Record<ObjectType, AdapterEntry>>>;

/** Which operations to give a type of record, and its files. */
interface Choice {
  readonly records: (type: ObjectType) => readonly Operation[];
  readonly files: (type: ObjectType) => readonly AttachmentOperation[];
}

/** Adds the operations on the files, and leaves the files out when there are none. */
function withFiles(
  entry: AdapterEntry,
  operations: readonly AttachmentOperation[],
): Pick<ObjectCapabilities, 'attachments'> {
  const { attachments } = entry;
  return attachments === undefined || operations.length === 0
    ? {}
    : { attachments: { ...attachments, operations } };
}

/** Adds the operations to each type of record, and leaves out a type that has none. */
function withOperations(
  entries: Entries,
  { records, files }: Choice,
): Capabilities['objects'] {
  return Object.fromEntries(
    ObjectType.options.flatMap(type => {
      const entry = entries[type];
      const operations = records(type);
      if (entry === undefined || operations.length === 0) {
        return [];
      }
      const { attachments: _files, ...rest } = entry;
      return [
        [type, { ...rest, operations, ...withFiles(entry, files(type)) }],
      ];
    }),
  );
}

/** Whether the adapter reads the report from its vendor. */
export function isNative(adapter: Adapter, kind: ReportKind): boolean {
  const native = NativeReportKind.safeParse(kind);
  return native.success && adapter.reports?.[native.data] !== undefined;
}

/** The reports that core computes for today only, unless the adapter says that its records hold more. */
const TODAY_ONLY: readonly ReportKind[] = ['aged_receivables', 'aged_payables'];

/** The reports, each with whether it is made for any day. */
const withDays = (adapter: Adapter): Capabilities['reports'] =>
  Object.fromEntries(
    ReportKind.options.flatMap(kind => {
      const entry = adapter.capabilities.reports[kind];
      const anyDay =
        !TODAY_ONLY.includes(kind) ||
        isNative(adapter, kind) ||
        entry?.anyDay === true;
      return entry === undefined ? [] : [[kind, { ...entry, anyDay }]];
    }),
  );

/** Everything that an adapter can do. Its operations and days follow from its handlers. */
export function capabilitiesOf(adapter: Adapter): Capabilities {
  const { capabilities } = adapter;
  return {
    ...capabilities,
    objects: withOperations(capabilities.objects, {
      records: type => operationsOf(adapter, type),
      files: type => fileOperationsOf(adapter, type),
    }),
    reports: withDays(adapter),
    ...(adapter.webhookSetup === undefined ? {} : { webhookSetup: true }),
  };
}

/** What was found for a company, without what the adapter or the access does not allow. */
export function allowedOf(
  found: Capabilities,
  { adapter, access }: { readonly adapter: Adapter; readonly access: Access },
): Capabilities {
  const { objects } = found;
  const canWrite = access === 'read_write';
  return {
    ...found,
    objects: withOperations(objects, {
      records: type => {
        const listed = objects[type]?.operations ?? [];
        return operationsOf(adapter, type).filter(
          one => listed.includes(one) && (canWrite || READS.includes(one)),
        );
      },
      files: type => {
        const listed = objects[type]?.attachments?.operations ?? [];
        return fileOperationsOf(adapter, type).filter(
          one => listed.includes(one) && (canWrite || FILE_READS.includes(one)),
        );
      },
    }),
  };
}
