import type { RecordType } from '../../model/objects';
import type { DeletedRecord, Page } from '../../model/operations';
import type { Result } from '../../model/result';
import type { Attachments } from '../../runtime/attachments';
import type { Connection } from '../../runtime/connection';
import type { Fields } from './record';

/** The operations on one type of record, for input that is right or wrong. */
export interface Part {
  list(query?: object): Promise<Result<Page<Fields>>>;
  all(query?: object): AsyncGenerator<Result<Fields>, void, undefined>;
  get(id: string): Promise<Result<Fields>>;
  create(input: object, options?: object): Promise<Result<Fields>>;
  update(
    id: string,
    changes: object,
    options?: object,
  ): Promise<Result<Fields>>;
  void(id: string, options?: object): Promise<Result<Fields>>;
  delete(id: string, options?: object): Promise<Result<void>>;
  listDeleted(query: object): Promise<Result<Page<DeletedRecord>>>;
  readonly attachments: Attachments;
}

/** Finds the part of a handle that works with one type of record. */
export function partOf(books: Connection, type: RecordType): Part {
  const parts: Readonly<Record<RecordType, Part>> = {
    account: books.accounts,
    contact: books.contacts,
    item: books.items,
    tax_rate: books.taxRates,
    tracking_category: books.trackingCategories,
    tracking_option: books.trackingOptions,
    invoice: books.invoices,
    credit_note: books.creditNotes,
    payment: books.payments,
    refund: books.refunds,
    bill: books.bills,
    vendor_credit: books.vendorCredits,
    bill_payment: books.billPayments,
    vendor_refund: books.vendorRefunds,
    journal_entry: books.journalEntries,
    estimate: books.estimates,
    purchase_order: books.purchaseOrders,
    bank_transaction: books.bankTransactions,
    transfer: books.transfers,
  };
  return parts[type];
}
