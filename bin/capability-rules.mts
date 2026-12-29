// The table in README.md of what each connector can do, made from what the connectors state.
// bin/capabilities.mts loads the connectors and writes the table.

import type { Capabilities } from '../src/model/operations.ts';

/** One connector, by the name of its accounting system. */
export interface Column {
  readonly name: string;
  readonly capabilities: Capabilities;
}

type Row<K extends string> = readonly [kind: K, label: string];

const RECORDS: readonly Row<keyof Capabilities['objects']>[] = [
  ['account', 'Accounts'],
  ['contact', 'Contacts'],
  ['item', 'Items'],
  ['tax_rate', 'Tax rates'],
  ['tracking_category', 'Tracking categories'],
  ['tracking_option', 'Tracking options'],
  ['invoice', 'Invoices'],
  ['credit_note', 'Credit notes'],
  ['payment', 'Payments'],
  ['refund', 'Refunds'],
  ['bill', 'Bills'],
  ['vendor_credit', 'Vendor credits'],
  ['bill_payment', 'Bill payments'],
  ['vendor_refund', 'Vendor refunds'],
  ['estimate', 'Estimates'],
  ['purchase_order', 'Purchase orders'],
  ['bank_transaction', 'Bank transactions'],
  ['transfer', 'Transfers between own accounts'],
  ['journal_entry', 'Journal entries'],
  ['ledger_line', 'Ledger lines'],
];

const REPORTS: readonly Row<keyof Capabilities['reports']>[] = [
  ['trial_balance', 'Trial balance'],
  ['profit_and_loss', 'Profit and loss'],
  ['balance_sheet', 'Balance sheet'],
  ['general_ledger', 'General ledger'],
  ['aged_receivables', 'Aged receivables'],
  ['aged_payables', 'Aged payables'],
];

const WRITES = ['create', 'update', 'void', 'delete'] as const;

const NOT_OFFERED = 'no';

function recordCell(
  { objects, absent = [] }: Capabilities,
  kind: keyof Capabilities['objects'],
): string {
  const operations = objects[kind]?.operations;
  if (operations === undefined) {
    return absent.includes(kind) ? 'not in this system' : NOT_OFFERED;
  }
  return ['read', ...WRITES.filter(one => operations.includes(one))].join(', ');
}

function reportCell(
  { reports }: Capabilities,
  kind: keyof Capabilities['reports'],
): string {
  const report = reports[kind];
  if (report === undefined) {
    return NOT_OFFERED;
  }
  const basis = report.basis.join(', ');
  return report.anyDay ? basis : `${basis}, for today only`;
}

/** What can be done with files on at least one type of record. */
function filesCell({ objects }: Capabilities): string {
  const all = Object.values(objects).flatMap(
    ({ attachments }) => attachments?.operations ?? [],
  );
  const listed = (['list', 'download', 'add', 'remove'] as const).filter(one =>
    all.includes(one),
  );
  return listed.length === 0 ? NOT_OFFERED : listed.join(', ');
}

const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;

/** One row for each type of record and each report, one column for each connector. */
export function capabilityTable(columns: readonly Column[]): string {
  const cells = columns.map(({ capabilities }) => capabilities);
  return [
    line(['', ...columns.map(({ name }) => name)]),
    line(['---', ...columns.map(() => '---')]),
    ...RECORDS.map(([kind, label]) =>
      line([label, ...cells.map(one => recordCell(one, kind))]),
    ),
    line(['Files attached to records', ...cells.map(filesCell)]),
    ...REPORTS.map(([kind, label]) =>
      line([label, ...cells.map(one => reportCell(one, kind))]),
    ),
  ].join('\n');
}

const START = '<!-- capabilities: written by npm run docs:capabilities -->';
const END = '<!-- end of capabilities -->';

/** The text with the table in place of what is between its two marks. */
export function withTable(text: string, table: string): string {
  const from = text.indexOf(START);
  const to = text.indexOf(END);
  if (from === -1 || to < from) {
    throw new Error(`The text needs the line ${START} and then ${END}.`);
  }
  return `${text.slice(0, from + START.length)}\n\n${table}\n\n${text.slice(to)}`;
}
