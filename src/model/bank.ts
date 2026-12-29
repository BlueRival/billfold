import { z } from 'zod';
import { DocumentLine, DocumentLineWrite } from './documents';
import { PaymentStatus } from './payments';
import {
  CurrencyCode,
  Decimal,
  LocalDate,
  MinorAmount,
  RemoteId,
} from './primitives';
import { RecordMeta, TaxMode } from './shared';

export const BankDirection = z.enum([
  /** Money came into the account. */
  'received',
  /** Money went out of the account. */
  'spent',
]);
export type BankDirection = z.infer<typeof BankDirection>;

const BankFields = {
  number: z.string().exactOptional(),
  direction: BankDirection,
  /** The bank, cash or credit card account that the money came into or went out of. */
  accountId: RemoteId,
  /** Who paid it or was paid. */
  contactId: RemoteId.exactOptional(),
  date: LocalDate,
  /** Every amount on the transaction is in this currency. */
  currency: CurrencyCode,
  /** How many units of the home currency one unit of the transaction's currency is worth. */
  exchangeRate: Decimal.exactOptional(),
  taxMode: TaxMode,
  reference: z.string().exactOptional(),
  memo: z.string().exactOptional(),
};
const BankWrite = z.strictObject({
  ...BankFields,
  lines: z.array(DocumentLineWrite).min(1).readonly(),
});

/**
 * Money that was received or spent with no invoice or bill: a sale paid at once, a fee, an expense
 * paid by card. The lines say what it was for.
 */
export const BankTransaction = z
  .strictObject({
    ...RecordMeta,
    ...BankFields,
    status: PaymentStatus,
    lines: z.array(DocumentLine).readonly(),
    subtotal: MinorAmount,
    taxTotal: MinorAmount,
    /** What came into the account or went out of it. The direction says which. */
    total: MinorAmount,
  })
  .readonly();
export type BankTransaction = z.infer<typeof BankTransaction>;
export const BankTransactionCreate = BankWrite.readonly();
export type BankTransactionCreate = z.infer<typeof BankTransactionCreate>;
export const BankTransactionUpdate = BankWrite.exactPartial().readonly();
export type BankTransactionUpdate = z.infer<typeof BankTransactionUpdate>;

const TransferWrite = z.strictObject({
  /** The account that the money leaves. */
  fromAccountId: RemoteId,
  /** The account that the money goes to. */
  toAccountId: RemoteId,
  date: LocalDate,
  /** What leaves the account it comes from, in the currency of that account. */
  amount: MinorAmount,
  currency: CurrencyCode,
  /** How many units of the home currency one unit of `currency` is worth. */
  exchangeRate: Decimal.exactOptional(),
  /** What comes into the other account, when that account has another currency. */
  received: z
    .strictObject({ amount: MinorAmount, currency: CurrencyCode })
    .readonly()
    .exactOptional(),
  reference: z.string().exactOptional(),
  memo: z.string().exactOptional(),
});

/** Money moved from one account of the company to another. Nothing was received or spent. */
export const Transfer = z
  .strictObject({
    ...RecordMeta,
    ...TransferWrite.shape,
    status: PaymentStatus,
  })
  .readonly();
export type Transfer = z.infer<typeof Transfer>;
export const TransferCreate = TransferWrite.readonly();
export type TransferCreate = z.infer<typeof TransferCreate>;
export const TransferUpdate = TransferWrite.exactPartial().readonly();
export type TransferUpdate = z.infer<typeof TransferUpdate>;
