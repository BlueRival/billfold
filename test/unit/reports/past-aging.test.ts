import { describe, expect, it } from 'vitest';
import type { CreditNote, Invoice } from '../../../src/model/documents';
import type { Payment } from '../../../src/model/payments';
import type { Refund } from '../../../src/model/refunds';
import { openOn } from '../../../src/reports/past-aging';
import type { PastSource } from '../../../src/reports/past-aging';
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
  allocations: CreditNote['allocations'] = [],
): CreditNote => ({
  ...invoice(total, balance),
  id: id('c1'),
  issueDate: day('2026-03-01'),
  allocations,
});

const payment = (
  amount: number,
  unallocated: number,
  allocations: Payment['allocations'] = [],
): Payment => ({
  id: id('p1'),
  contactId: id('ada'),
  date: day('2026-03-05'),
  currency: company.homeCurrency,
  status: 'posted',
  amount,
  unallocated,
  allocations,
});

const refund = (
  amount: number,
  documentType: 'credit_note' | 'payment',
): Refund => ({
  id: id('r1'),
  contactId: id('ada'),
  date: day('2026-03-25'),
  currency: company.homeCurrency,
  status: 'posted',
  amount,
  unallocated: 0,
  allocations: [
    {
      documentType,
      documentId: id(documentType === 'payment' ? 'p1' : 'c1'),
      amount,
    },
  ],
});

const NOTHING: PastSource = {
  documents: [],
  credits: [],
  payments: [],
  refunds: [],
};

/** What was open of the invoice, the credit and the payment, or the code of the failure. */
const leftOn = (date: string, source: Partial<PastSource>) => {
  const found = openOn({ ...NOTHING, ...source }, day(date));
  return found.ok
    ? [
        found.value.documents.map(({ balance }) => balance),
        found.value.credits.map(({ balance }) => balance),
        found.value.payments.map(({ unallocated }) => unallocated),
      ]
    : found.error.code;
};

const toInvoice = (amount: number, date?: string) => ({
  documentType: 'invoice' as const,
  documentId: id('i1'),
  amount,
  ...(date === undefined ? {} : { date: day(date) }),
});

describe('what was open on a past day', () => {
  it('takes a paid invoice back to the days before and after the payment', () => {
    const books = {
      documents: [invoice(100, 0)],
      payments: [
        { ...payment(100, 0, [toInvoice(100)]), date: day('2026-03-20') },
      ],
    };
    expect(leftOn('2026-03-09', books)).toEqual([[], [], []]);
    expect(leftOn('2026-03-19', books)).toEqual([[100], [], []]);
    expect(leftOn('2026-03-20', books)).toEqual([[], [], []]);
  });

  it('keeps money paid before the invoice as credit until the invoice is there', () => {
    for (const date of [undefined, '2026-03-05']) {
      const books = {
        documents: [invoice(100, 40)],
        payments: [payment(80, 20, [toInvoice(60, date)])],
      };
      expect(leftOn('2026-03-09', books)).toEqual([[], [], [80]]);
      expect(leftOn('2026-03-10', books)).toEqual([[40], [], [20]]);
    }
  });

  it('uses the day on which a payment or a credit was used', () => {
    const paid = {
      documents: [invoice(100, 40)],
      payments: [payment(80, 20, [toInvoice(60, '2026-03-15')])],
    };
    expect(leftOn('2026-03-14', paid)).toEqual([[100], [], [80]]);
    expect(leftOn('2026-03-15', paid)).toEqual([[40], [], [20]]);
    const used = [
      { documentId: id('i1'), amount: 30, date: day('2026-03-12') },
    ];
    const credited = {
      documents: [invoice(100, 70)],
      credits: [credit(50, 20, used)],
    };
    expect(leftOn('2026-03-11', credited)).toEqual([[100], [50], []]);
    expect(leftOn('2026-03-12', credited)).toEqual([[70], [20], []]);
  });

  it('counts a credit used in a payment once', () => {
    const books = {
      documents: [invoice(100, 0)],
      credits: [credit(30, 0)],
      payments: [
        {
          ...payment(70, 0, [
            toInvoice(100),
            { documentType: 'credit_note', documentId: id('c1'), amount: 30 },
          ]),
          date: day('2026-03-20'),
        },
      ],
    };
    expect(leftOn('2026-03-19', books)).toEqual([[100], [30], []]);
    expect(leftOn('2026-03-20', books)).toEqual([[], [], []]);
  });

  it('gives back what a refund paid back, before its day', () => {
    const ofCredit = {
      credits: [credit(50, 0)],
      refunds: [refund(50, 'credit_note')],
    };
    expect(leftOn('2026-03-24', ofCredit)).toEqual([[], [50], []]);
    expect(leftOn('2026-03-25', ofCredit)).toEqual([[], [], []]);
    const ofPayment = {
      payments: [payment(50, 20)],
      refunds: [refund(30, 'payment')],
    };
    expect(leftOn('2026-03-24', ofPayment)).toEqual([[], [], [50]]);
    expect(leftOn('2026-03-25', ofPayment)).toEqual([[], [], [20]]);
  });

  it('takes the part of a payment that is used on a journal entry', () => {
    const books = {
      payments: [
        payment(50, 0, [
          { documentType: 'journal_entry', documentId: id('j1'), amount: 50 },
        ]),
      ],
    };
    expect(leftOn('2026-03-05', books)).toEqual([[], [], []]);
  });

  it('leaves out drafts and what is void', () => {
    const books = {
      documents: [{ ...invoice(100, 100), status: 'draft' as const }],
      credits: [{ ...credit(100, 100), status: 'void' as const }],
      payments: [
        { ...payment(100, 0, [toInvoice(100)]), status: 'void' as const },
      ],
      refunds: [{ ...refund(100, 'payment'), status: 'void' as const }],
    };
    expect(leftOn('2026-03-31', books)).toEqual([[], [], []]);
  });

  it('refuses a balance that the records do not explain, once the record is there', () => {
    const books = { documents: [invoice(100, 60)] };
    expect(leftOn('2026-03-10', books)).toBe('response_invalid');
    expect(leftOn('2026-03-09', books)).toEqual([[], [], []]);
  });
});
