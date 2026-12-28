// The table of what each connector can do, on made-up capabilities.

import { describe, expect, it } from 'vitest';
import { capabilityTable, withTable } from '../../bin/capability-rules.mts';
import type { Capabilities } from '../../src/model/operations.ts';

const RECORD = {
  fields: {},
  createModes: [],
  modifiedSince: 'none',
  optimisticConcurrency: false,
} as const;

const ACME: Capabilities = {
  contactRoles: 'separate',
  currencies: 'any',
  objects: {
    account: { ...RECORD, operations: ['list', 'get'] },
    invoice: {
      ...RECORD,
      operations: ['list', 'get', 'create', 'void', 'list_deleted'],
      attachments: { operations: ['add', 'list'] },
    },
  },
  absent: ['vendor_credit'],
  reports: {
    trial_balance: { basis: ['accrual', 'cash'], anyDay: true },
    aged_payables: { basis: ['accrual'], anyDay: false },
  },
};

const rowOf = (label: string) =>
  capabilityTable([{ name: 'Acme Books', capabilities: ACME }])
    .split('\n')
    .find(line => line.startsWith(`| ${label} |`));

describe('capabilityTable', () => {
  it('has the name of each connector over its column', () => {
    const columns = ['Acme Books', 'Other'].map(name => ({
      name,
      capabilities: ACME,
    }));
    expect(capabilityTable(columns)).toContain('|  | Acme Books | Other |');
  });

  it.each([
    ['Accounts', 'read'],
    ['Invoices', 'read, create, void'],
    ['Vendor credits', 'not in this system'],
    ['Bills', 'no'],
    ['Files attached to records', 'list, add'],
    ['Trial balance', 'accrual, cash'],
    ['Aged payables', 'accrual, for today only'],
    ['General ledger', 'no'],
  ])('says for %s: %s', (label, cell) => {
    expect(rowOf(label)).toBe(`| ${label} | ${cell} |`);
  });
});

describe('withTable', () => {
  const START = '<!-- capabilities: written by npm run docs:capabilities -->';
  const END = '<!-- end of capabilities -->';

  it('puts the table between the marks and keeps the rest', () => {
    expect(withTable(`a\n${START}\nold\n${END}\nb`, 'new')).toBe(
      `a\n${START}\n\nnew\n\n${END}\nb`,
    );
  });

  it('fails when a mark is missing', () => {
    expect(() => withTable(`a\n${START}`, 'new')).toThrow('needs the line');
  });
});
