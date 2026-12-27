import type { ObjectType } from '../model/operations';
import { ok } from '../model/result';
import type { Result } from '../model/result';
import type { PastSource } from '../reports/uses';
import { collect } from './report-sources';
import type { ReportSources } from './report-sources';

// The records of each side of the books: what is owed, and everything that lowers it.

type Documents = ReportSources['invoices'] | ReportSources['bills'];

/** Every item of one list. */
interface Listed<T> {
  readonly all: () => AsyncGenerator<Result<T>, void, undefined>;
}

/** The lists that core ages: what is owed, what is credited, what is paid, and what is paid back. */
export interface OpenLists {
  readonly documents: Documents;
  readonly credits: Listed<PastSource['credits'][number]>;
  readonly creditType: ObjectType;
  readonly payments: Listed<PastSource['payments'][number]>;
  readonly refunds: Listed<PastSource['refunds'][number]>;
  readonly refundType: ObjectType;
}

/** Every item of a list, or none when the system does not have such records. */
const collectOf = async <T>(
  list: Listed<T>,
  isAbsent: boolean,
): Promise<Result<readonly T[]>> =>
  isAbsent ? ok([]) : await collect(list.all());

/** Every item of the lists of documents, credits and payments, or the first failure. */
export async function recordsOf(
  lists: OpenLists,
  absent: readonly ObjectType[],
): Promise<Result<Omit<PastSource, 'refunds'>>> {
  const documents = await collect(lists.documents.all());
  if (!documents.ok) {
    return documents;
  }
  const credits = await collectOf(
    lists.credits,
    absent.includes(lists.creditType),
  );
  if (!credits.ok) {
    return credits;
  }
  const payments = await collect(lists.payments.all());
  return payments.ok
    ? ok({
        documents: documents.value,
        credits: credits.value,
        payments: payments.value,
      })
    : payments;
}

/** Every item of all four lists, or the first failure. */
export async function everythingOf(
  lists: OpenLists,
  absent: readonly ObjectType[],
): Promise<Result<PastSource>> {
  const records = await recordsOf(lists, absent);
  if (!records.ok) {
    return records;
  }
  const refunds = await collectOf(
    lists.refunds,
    absent.includes(lists.refundType),
  );
  return refunds.ok
    ? ok({ ...records.value, refunds: refunds.value })
    : refunds;
}

/** What customers owe and what they have in credit. */
export const receivable = (sources: ReportSources): OpenLists => ({
  documents: sources.invoices,
  credits: sources.creditNotes,
  creditType: 'credit_note',
  payments: sources.payments,
  refunds: sources.refunds,
  refundType: 'refund',
});

/** What the company owes vendors and what it has in credit with them. */
export const payable = (sources: ReportSources): OpenLists => ({
  documents: sources.bills,
  credits: sources.vendorCredits,
  creditType: 'vendor_credit',
  payments: sources.billPayments,
  refunds: sources.vendorRefunds,
  refundType: 'vendor_refund',
});
