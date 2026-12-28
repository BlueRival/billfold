import { describe, expect, it } from 'vitest';
import {
  BankTransaction,
  BankTransactionCreate,
  BankTransactionUpdate,
} from '../../../src/model/bank';

const input = {
  direction: 'spent',
  accountId: 'bank-1',
  date: '2026-12-12',
  currency: 'USD',
  taxMode: 'none',
  lines: [{ accountId: 'fees', amount: 1200, tracking: [] }],
};
const read = {
  ...input,
  id: 'bt-1',
  status: 'posted',
  subtotal: 1200,
  taxTotal: 0,
  total: 1200,
};

describe('bank transactions', () => {
  it('reads one with or without a contact', () => {
    expect(BankTransaction.parse(read)).toEqual(read);
    const paid = { ...read, contactId: 'vendor-1' };
    expect(BankTransaction.parse(paid)).toEqual(paid);
  });

  it('creates one with a direction, an account and a line', () => {
    expect(BankTransactionCreate.parse(input)).toEqual(input);
    const { direction: _direction, ...undirected } = input;
    const { accountId: _account, ...nowhere } = input;
    for (const wrong of [undirected, nowhere, { ...input, lines: [] }]) {
      expect(BankTransactionCreate.safeParse(wrong).success).toBe(false);
    }
  });

  it('updates any part of one, but not its status', () => {
    expect(BankTransactionUpdate.parse({ memo: 'x' })).toEqual({ memo: 'x' });
    const changes = { status: 'void' };
    expect(BankTransactionUpdate.safeParse(changes).success).toBe(false);
  });
});
