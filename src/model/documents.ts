import { z } from 'zod';
import {
  CurrencyCode,
  Decimal,
  LocalDate,
  MinorAmount,
  RemoteId,
} from './primitives';
import { RecordMeta, TaxMode, TrackingRef } from './shared';

export const DocumentStatus = z.enum([
  /** Not in the books yet. */
  'draft',
  /** Submitted, and not approved yet. */
  'awaiting_approval',
  /** In the books, with something left to pay or to use. */
  'open',
  /** In the books, with nothing left to pay or to use. */
  'closed',
  'void',
]);
export type DocumentStatus = z.infer<typeof DocumentStatus>;

const LineFields = {
  description: z.string().exactOptional(),
  itemId: RemoteId.exactOptional(),
  accountId: RemoteId.exactOptional(),
  quantity: Decimal.exactOptional(),
  /** The price of one, before the discount. It includes tax exactly when `amount` does. */
  unitPrice: Decimal.exactOptional(),
  discountPercent: Decimal.exactOptional(),
  /** The line after its discount. It includes tax only when `taxMode` is `inclusive`. */
  amount: MinorAmount,
  taxRateId: RemoteId.exactOptional(),
  taxAmount: MinorAmount.exactOptional(),
  tracking: z.array(TrackingRef).readonly(),
};

export const DocumentLine = z
  .strictObject({ id: RemoteId.exactOptional(), ...LineFields })
  .readonly();
export type DocumentLine = z.infer<typeof DocumentLine>;

export const DocumentLineWrite = z.strictObject(LineFields).readonly();
export type DocumentLineWrite = z.infer<typeof DocumentLineWrite>;

/** A part of a credit that is used to pay a document. */
export const CreditAllocation = z
  .strictObject({
    /** An invoice for a credit note, a bill for a vendor credit. */
    documentId: RemoteId,
    amount: MinorAmount,
    date: LocalDate.exactOptional(),
  })
  .readonly();
export type CreditAllocation = z.infer<typeof CreditAllocation>;

const DocumentFields = {
  number: z.string().exactOptional(),
  contactId: RemoteId,
  issueDate: LocalDate,
  /** Every amount on the document is in this currency. */
  currency: CurrencyCode,
  /** How many units of the home currency one unit of the document's currency is worth. */
  exchangeRate: Decimal.exactOptional(),
  taxMode: TaxMode,
  reference: z.string().exactOptional(),
  memo: z.string().exactOptional(),
};
const OwedFields = {
  ...DocumentFields,
  dueDate: LocalDate.exactOptional(),
};
const Allocations = z.array(CreditAllocation).readonly();

// What only a read has, and what only a write has.
const SumFields = {
  ...RecordMeta,
  lines: z.array(DocumentLine).readonly(),
  subtotal: MinorAmount,
  taxTotal: MinorAmount,
  total: MinorAmount,
};
const ReadFields = {
  ...SumFields,
  status: DocumentStatus,
  /** What is still due, or for a credit what is not used yet. */
  balance: MinorAmount,
};
const WriteFields = {
  lines: z.array(DocumentLineWrite).min(1).readonly(),
  /** True puts the document in the books, or makes an estimate or an order open. False keeps a draft. */
  post: z.boolean(),
};

const OwedRead = z.strictObject({ ...ReadFields, ...OwedFields });
const OwedWrite = z.strictObject({ ...WriteFields, ...OwedFields });
const CreditRead = z.strictObject({
  ...ReadFields,
  ...DocumentFields,
  allocations: Allocations,
});
const CreditWrite = z.strictObject({
  ...WriteFields,
  ...DocumentFields,
  allocations: Allocations.exactOptional(),
});

/** What a customer owes the company. */
export const Invoice = OwedRead.readonly();
export type Invoice = z.infer<typeof Invoice>;
export const InvoiceCreate = OwedWrite.readonly();
export type InvoiceCreate = z.infer<typeof InvoiceCreate>;
export const InvoiceUpdate = OwedWrite.exactPartial().readonly();
export type InvoiceUpdate = z.infer<typeof InvoiceUpdate>;

/** What the company owes a vendor. */
export const Bill = OwedRead.readonly();
export type Bill = z.infer<typeof Bill>;
export const BillCreate = OwedWrite.readonly();
export type BillCreate = z.infer<typeof BillCreate>;
export const BillUpdate = OwedWrite.exactPartial().readonly();
export type BillUpdate = z.infer<typeof BillUpdate>;

/** A credit that the company gives a customer. */
export const CreditNote = CreditRead.readonly();
export type CreditNote = z.infer<typeof CreditNote>;
export const CreditNoteCreate = CreditWrite.readonly();
export type CreditNoteCreate = z.infer<typeof CreditNoteCreate>;
export const CreditNoteUpdate = CreditWrite.exactPartial().readonly();
export type CreditNoteUpdate = z.infer<typeof CreditNoteUpdate>;

/** A credit that a vendor gives the company. */
export const VendorCredit = CreditRead.readonly();
export type VendorCredit = z.infer<typeof VendorCredit>;
export const VendorCreditCreate = CreditWrite.readonly();
export type VendorCreditCreate = z.infer<typeof VendorCreditCreate>;
export const VendorCreditUpdate = CreditWrite.exactPartial().readonly();
export type VendorCreditUpdate = z.infer<typeof VendorCreditUpdate>;

export const EstimateStatus = z.enum([
  'draft',
  'awaiting_approval',
  /** Given to the customer, who has not answered. It stays open after its `expiryDate`. */
  'open',
  'accepted',
  'declined',
  /** An invoice was made from it. */
  'invoiced',
  /** Finished in another way. */
  'closed',
  'void',
]);
export type EstimateStatus = z.infer<typeof EstimateStatus>;

export const PurchaseOrderStatus = z.enum([
  'draft',
  'awaiting_approval',
  /** Ordered, and not all of it billed. */
  'open',
  /** Billed, or finished in another way. */
  'closed',
  'void',
]);
export type PurchaseOrderStatus = z.infer<typeof PurchaseOrderStatus>;

/** An update says what becomes of a record in one way. */
const hasOneWay = ({
  post,
  status,
}: {
  readonly post?: boolean;
  readonly status?: string;
}): boolean => post === undefined || status === undefined;
const ONE_WAY = {
  path: ['status'],
  error: 'An update takes `post` or `status`, and not both.',
};

const EstimateFields = {
  ...DocumentFields,
  expiryDate: LocalDate.exactOptional(),
};
const EstimateWrite = z.strictObject({ ...WriteFields, ...EstimateFields });

/** What the company would charge a customer. It is not in the books. */
export const Estimate = z
  .strictObject({ ...SumFields, ...EstimateFields, status: EstimateStatus })
  .readonly();
export type Estimate = z.infer<typeof Estimate>;
export const EstimateCreate = EstimateWrite.readonly();
export type EstimateCreate = z.infer<typeof EstimateCreate>;
export const EstimateUpdate = EstimateWrite.extend({
  status: EstimateStatus.exclude(['draft', 'awaiting_approval', 'void']),
})
  .exactPartial()
  .refine(hasOneWay, ONE_WAY)
  .readonly();
export type EstimateUpdate = z.infer<typeof EstimateUpdate>;

const OrderFields = {
  ...DocumentFields,
  /** The day the goods or services are expected. */
  expectedDate: LocalDate.exactOptional(),
};
const OrderWrite = z.strictObject({ ...WriteFields, ...OrderFields });

/** What the company wants to buy from a vendor. It is not in the books. */
export const PurchaseOrder = z
  .strictObject({ ...SumFields, ...OrderFields, status: PurchaseOrderStatus })
  .readonly();
export type PurchaseOrder = z.infer<typeof PurchaseOrder>;
export const PurchaseOrderCreate = OrderWrite.readonly();
export type PurchaseOrderCreate = z.infer<typeof PurchaseOrderCreate>;
export const PurchaseOrderUpdate = OrderWrite.extend({
  status: PurchaseOrderStatus.exclude(['draft', 'awaiting_approval', 'void']),
})
  .exactPartial()
  .refine(hasOneWay, ONE_WAY)
  .readonly();
export type PurchaseOrderUpdate = z.infer<typeof PurchaseOrderUpdate>;
