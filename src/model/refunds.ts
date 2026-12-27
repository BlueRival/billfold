import { z } from 'zod';
import { PaymentStatus } from './payments';
import {
  CurrencyCode,
  Decimal,
  LocalDate,
  MinorAmount,
  RemoteId,
} from './primitives';
import { RecordMeta } from './shared';

const Refunded = z.enum([
  'credit_note',
  'payment',
  'vendor_credit',
  'bill_payment',
]);

/** A part of a refund that pays back one credit, or what a payment had left. */
export const RefundAllocation = z
  .strictObject({
    documentType: Refunded,
    documentId: RemoteId,
    amount: MinorAmount.positive(),
  })
  .readonly();
export type RefundAllocation = z.infer<typeof RefundAllocation>;

// The allocations of a refund that can pay back only records of these kinds.
function allocationsOf(
  kinds: readonly z.infer<typeof Refunded>[],
): z.ZodType<readonly RefundAllocation[]> {
  return z
    .array(
      RefundAllocation.refine(
        ({ documentType }) => kinds.includes(documentType),
        {
          path: ['documentType'],
          error: `The record must be one of: ${kinds.join(', ')}.`,
        },
      ),
    )
    .readonly();
}
const ToCustomer = allocationsOf(['credit_note', 'payment']);
const FromVendor = allocationsOf(['vendor_credit', 'bill_payment']);

const RefundFields = {
  contactId: RemoteId,
  date: LocalDate,
  currency: CurrencyCode,
  exchangeRate: Decimal.exactOptional(),
  amount: MinorAmount.positive(),
  /** The account that the money comes out of, or for a vendor refund goes into. */
  accountId: RemoteId.exactOptional(),
  reference: z.string().exactOptional(),
  memo: z.string().exactOptional(),
};
const ReadFields = {
  ...RecordMeta,
  ...RefundFields,
  status: PaymentStatus,
  /** Zero when the accounting system empties a refund that is voided. */
  amount: MinorAmount.nonnegative(),
  /** What is left of the amount after the allocations. */
  unallocated: MinorAmount,
};

type Allocated = {
  readonly amount: MinorAmount;
  readonly allocations: readonly RefundAllocation[];
};

const isCovered = ({ amount, allocations }: Allocated): boolean =>
  allocations.reduce((sum, part) => sum + part.amount, 0) <= amount;
const NOT_COVERED = {
  path: ['allocations'],
  message: 'The allocations come to more than the amount of the refund.',
};

/** Money that is paid back to a customer. */
export const Refund = z
  .strictObject({ ...ReadFields, allocations: ToCustomer })
  .readonly();
export type Refund = z.infer<typeof Refund>;
export const RefundCreate = z
  .strictObject({ ...RefundFields, allocations: ToCustomer })
  .readonly()
  .refine(isCovered, NOT_COVERED);
export type RefundCreate = z.infer<typeof RefundCreate>;

/** Money that a vendor pays back. */
export const VendorRefund = z
  .strictObject({ ...ReadFields, allocations: FromVendor })
  .readonly();
export type VendorRefund = z.infer<typeof VendorRefund>;
export const VendorRefundCreate = z
  .strictObject({ ...RefundFields, allocations: FromVendor })
  .readonly()
  .refine(isCovered, NOT_COVERED);
export type VendorRefundCreate = z.infer<typeof VendorRefundCreate>;
