import { describe, expect, it } from 'vitest';
import type { CreditNote, Invoice } from '../../../src/model/documents';
import type { LedgerLine } from '../../../src/model/journals';
import type { Payment } from '../../../src/model/payments';
import { CurrencyCode } from '../../../src/model/primitives';
import { cashLines } from '../../../src/reports/cash-ledger';
import type { CashSource } from '../../../src/reports/cash-ledger';
import { company, day, id } from './books';

const invoice = (total: number, balance: number): Invoice => ({
  id: id('i1'),
  contactId: id('ada'),
  issueDate: day('2026-03-10'),
  currency: company.homeCurrency,
  taxMode: 'none',
  status: balance === 0 ? 'closed' : 'open',
  lines: [],
  subtotal: total,
  taxTotal: 0,
  total,
  balance,
});

const credit = (
  total: number,
  balance: number,
  allocations: CreditNote['allocations'],
): CreditNote => ({
  ...invoice(total, balance),
  id: id('c1'),
  issueDate: day('2026-03-01'),
  allocations,
});

/** Money for the invoice. */
const payment = (key: string, date: string, amount: number): Payment => ({
  id: id(key),
  contactId: id('ada'),
  date: day(date),
  currency: company.homeCurrency,
  status: 'posted',
  amount,
  unallocated: 0,
  allocations: [{ documentType: 'invoice', documentId: id('i1'), amount }],
});

const NOTHING = { documents: [], credits: [], payments: [], refunds: [] };

const booksOf = (
  receivable: Partial<CashSource['receivable']>,
  more: Partial<CashSource> = {},
): CashSource => ({
  receivable: { ...NOTHING, ...receivable },
  payable: NOTHING,
  ...more,
});

type Source = Pick<LedgerLine, 'sourceType' | 'sourceId'>;

/** A line for an amount: a debit above zero, a credit below. */
const line = (
  accountId: string,
  amount: number,
  source: Source = { sourceType: 'invoice', sourceId: id('i1') },
): LedgerLine => ({
  id: id(`${accountId}-${String(amount)}`),
  ...source,
  date: day('2026-03-10'),
  accountId: id(accountId),
  side: amount < 0 ? 'credit' : 'debit',
  amount: Math.abs(amount),
  currency: company.homeCurrency,
  homeAmount: Math.abs(amount),
  tracking: [],
});

const SALE = [line('receivable', 100), line('sales', -90), line('tax', -10)];

/** The lines as "day account amount", without those of nothing, or the code of the failure. */
const cash = (
  lines: readonly LedgerLine[],
  source: CashSource,
  to = '2026-12-31',
) => {
  const found = cashLines(lines, source, day(to));
  return found.ok
    ? found.value
        .filter(({ homeAmount }) => homeAmount !== 0)
        .map(
          ({ date, accountId, side, homeAmount }) =>
            `${date} ${accountId} ${side === 'debit' ? '' : '-'}${String(homeAmount)}`,
        )
    : found.error.code;
};

describe('the ledger on the cash basis', () => {
  it('counts each document in the share that is paid, on the day of the payment, with its tax', () => {
    const paid = booksOf({
      documents: [invoice(100, 50)],
      payments: [payment('p1', '2026-04-02', 50)],
    });
    expect(cash(SALE, paid)).toEqual([
      '2026-04-02 receivable 50',
      '2026-04-02 sales -45',
      '2026-04-02 tax -5',
    ]);
    expect(cash(SALE, booksOf({ documents: [invoice(100, 100)] }))).toEqual([]);
  });

  it('comes to the whole document after payments that do not divide it, in balance after each', () => {
    const source = booksOf({
      documents: [invoice(100, 0)],
      payments: [
        payment('p2', '2026-05-01', 67),
        payment('p1', '2026-04-01', 33),
      ],
    });
    const lines = [line('receivable', 100), line('a', -50), line('b', -50)];
    expect(cash(lines, source)).toEqual([
      '2026-04-01 receivable 34',
      '2026-04-01 a -17',
      '2026-04-01 b -17',
      '2026-05-01 receivable 66',
      '2026-05-01 a -33',
      '2026-05-01 b -33',
    ]);
  });

  it('counts a credit and the invoice it was used on, on the day of the use', () => {
    const used = [
      { documentId: id('i1'), amount: 30, date: day('2026-03-20') },
    ];
    const source = booksOf({
      documents: [invoice(100, 70)],
      credits: [credit(30, 0, used)],
    });
    const own = { sourceType: 'credit_note', sourceId: id('c1') } as const;
    const lines = [
      line('receivable', 100),
      line('sales', -100),
      line('receivable', -30, own),
      line('returns', 30, own),
    ];
    expect(cash(lines, source)).toEqual([
      '2026-03-20 receivable 30',
      '2026-03-20 sales -30',
      '2026-03-20 receivable -30',
      '2026-03-20 returns 30',
    ]);
  });

  it('keeps every line of anything else as it is', () => {
    const lines = [
      line('bank', 50, { sourceType: 'payment', sourceId: id('p9') }),
      line('sales', -20, { sourceType: 'journal_entry' }),
      line('fees', 5, { sourceType: 'other' }),
    ];
    expect(cash(lines, booksOf({}))).toEqual([
      '2026-03-10 bank 50',
      '2026-03-10 sales -20',
      '2026-03-10 fees 5',
    ]);
  });

  it('counts a document of nothing on its own day, and one that is void never', () => {
    const lines = [line('sales', -20), line('discount', 20)];
    const nothing = booksOf({ documents: [invoice(0, 0)] });
    expect(cash(lines, nothing)).toEqual([
      '2026-03-10 sales -20',
      '2026-03-10 discount 20',
    ]);
    const isVoid = { ...invoice(0, 0), status: 'void' as const };
    expect(cash(lines, booksOf({ documents: [isVoid] }))).toEqual([]);
  });

  it('counts bills in the same way', () => {
    const own = { sourceType: 'bill', sourceId: id('i1') } as const;
    const lines = [line('payable', -100, own), line('rent', 100, own)];
    const source = booksOf(
      {},
      {
        payable: {
          ...NOTHING,
          documents: [invoice(100, 60)],
          payments: [
            {
              ...payment('p1', '2026-04-02', 40),
              allocations: [
                { documentType: 'bill', documentId: id('i1'), amount: 40 },
              ],
            },
          ],
        },
      },
    );
    expect(cash(lines, source)).toEqual([
      '2026-04-02 payable -40',
      '2026-04-02 rent 40',
    ]);
  });

  it('is refused when something is missing', () => {
    const open = booksOf({ documents: [invoice(100, 100)] });
    const cases: readonly [readonly LedgerLine[], CashSource][] = [
      // A payment is missing.
      [SALE, booksOf({ documents: [invoice(100, 60)] })],
      // The document of the lines is missing, or the lines name none.
      [SALE, booksOf({})],
      [[line('sales', -5, { sourceType: 'invoice' })], open],
      // The lines of the document are missing, all or one.
      [[], open],
      [SALE.slice(1), open],
      [
        [],
        booksOf(
          {},
          { payable: { ...NOTHING, documents: [invoice(100, 100)] } },
        ),
      ],
    ];
    for (const [lines, source] of cases) {
      expect(cash(lines, source)).toBe('response_invalid');
    }
  });

  it('needs no lines of a document that came later, or that the ledger does not hold', () => {
    const later = booksOf({ documents: [invoice(100, 100)] });
    expect(cash([], later, '2026-03-09')).toEqual([]);
    const foreign = {
      ...invoice(100, 100),
      currency: CurrencyCode.parse('EUR'),
    };
    const source = booksOf({ documents: [foreign] });
    expect(cash([], source)).toBe('response_invalid');
    expect(cash([], { ...source, onlyIn: company.homeCurrency })).toEqual([]);
  });
});
