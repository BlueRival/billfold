import { describe, expect, it } from 'vitest';
import {
  Refund,
  RefundCreate,
  VendorRefund,
  VendorRefundCreate,
} from '../../../src/model/refunds';

type Allocation = {
  readonly documentType: string;
  readonly documentId: string;
  readonly amount: number;
};
const of = (documentType: string, amount: number): Allocation => ({
  documentType,
  documentId: 'credit-1',
  amount,
});
const refund = (...allocations: readonly Allocation[]) => ({
  contactId: 'contact-1',
  date: '2026-12-13',
  currency: 'USD',
  amount: 1000,
  allocations,
});
const recorded = (...allocations: readonly Allocation[]) => ({
  ...refund(...allocations),
  id: 'refund-1',
  status: 'posted',
  unallocated: 0,
});

describe('RefundCreate', () => {
  it.each([
    ['no credit', refund()],
    ['part of the amount', refund(of('credit_note', 400))],
    ['two credits', refund(of('credit_note', 400), of('payment', 600))],
  ])('accepts %s', (_what, input) => {
    expect(RefundCreate.parse(input)).toEqual(input);
  });

  it.each([
    ['a refund', RefundCreate, 'payment'],
    ['a vendor refund', VendorRefundCreate, 'bill_payment'],
  ])(
    'refuses %s that pays back more than its amount',
    (_what, schema, kind) => {
      const input = refund(of(kind, 400), of(kind, 601));
      expect(schema.safeParse(input).error?.issues).toEqual([
        {
          code: 'custom',
          path: ['allocations'],
          message:
            'The allocations come to more than the amount of the refund.',
        },
      ]);
    },
  );

  it('is above zero when it is made, and can be zero once it is void', () => {
    const none = { ...recorded(), amount: 0, status: 'void' };
    expect(RefundCreate.safeParse({ ...refund(), amount: 0 }).success).toBe(
      false,
    );
    expect(Refund.parse(none)).toEqual(none);
  });

  it('refuses an allocation below zero', () => {
    const input = refund(of('credit_note', -1));
    expect(RefundCreate.safeParse(input).error?.issues).toMatchObject([
      { path: ['allocations', 0, 'amount'] },
    ]);
  });
});

describe('the two kinds of refund', () => {
  it.each([
    ['credit_note', true, false],
    ['payment', true, false],
    ['vendor_credit', false, true],
    ['bill_payment', false, true],
    ['invoice', false, false],
  ])(
    'a refund of %s goes to a customer: %s, comes from a vendor: %s',
    (kind, toCustomer, fromVendor) => {
      const input = refund(of(kind, 1));
      const read = recorded(of(kind, 1));
      expect(RefundCreate.safeParse(input).success).toBe(toCustomer);
      expect(Refund.safeParse(read).success).toBe(toCustomer);
      expect(VendorRefundCreate.safeParse(input).success).toBe(fromVendor);
      expect(VendorRefund.safeParse(read).success).toBe(fromVendor);
    },
  );
});
