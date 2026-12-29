import { describe, expect, it } from 'vitest';
import {
  BankTransaction,
  BankTransactionCreate,
  BankTransactionUpdate,
  Transfer,
  TransferCreate,
  TransferUpdate,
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

describe('transfers', () => {
  const moved = {
    fromAccountId: 'bank-1',
    toAccountId: 'savings',
    date: '2026-12-12',
    currency: 'USD',
    amount: 5000,
  };

  it('reads one within a currency and one into another', () => {
    const one = { ...moved, id: 'tr-1', status: 'posted' };
    const abroad = { ...one, received: { amount: 4300, currency: 'EUR' } };
    expect(Transfer.parse(one)).toEqual(one);
    expect(Transfer.parse(abroad)).toEqual(abroad);
  });

  it('creates one only with both accounts', () => {
    expect(TransferCreate.parse(moved)).toEqual(moved);
    const { toAccountId: _to, ...nowhere } = moved;
    expect(TransferCreate.safeParse(nowhere).success).toBe(false);
  });

  it('updates any part of one, but not its status', () => {
    expect(TransferUpdate.parse({ amount: 1 })).toEqual({ amount: 1 });
    expect(TransferUpdate.safeParse({ status: 'void' }).success).toBe(false);
  });
});
