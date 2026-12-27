import type { CreditNote, Invoice } from '../model/documents';
import type { Payment } from '../model/payments';
import type {
  CurrencyCode,
  LocalDate,
  MinorAmount,
  RemoteId,
} from '../model/primitives';
import type { Refund } from '../model/refunds';

// What was used of each document, credit and payment, and when (architecture.md section 6). The
// uses are the allocations of credits, payments and refunds.

/** A payment of receivables or of payables. */
type Paid = Pick<
  Payment,
  | 'id'
  | 'contactId'
  | 'date'
  | 'currency'
  | 'exchangeRate'
  | 'status'
  | 'amount'
  | 'unallocated'
> & {
  readonly allocations: readonly {
    readonly documentType: string;
    readonly documentId: RemoteId;
    readonly amount: MinorAmount;
    readonly date?: LocalDate;
  }[];
};

/** A refund to a customer or from a vendor. */
type PaidBack = Pick<Refund, 'date' | 'status' | 'allocations'>;

/** What was open, or is open, of one side of the books. */
export interface OpenRecords {
  readonly documents: readonly Invoice[];
  readonly credits: readonly CreditNote[];
  readonly payments: readonly Paid[];
}

/** All records of one side of the books, those that are closed too. */
export interface PastSource extends OpenRecords {
  readonly refunds: readonly PaidBack[];
}

export type Side = 'document' | 'credit' | 'payment';

/** A record that has a balance: what it began with, and what is left of it today. */
export interface Balance {
  readonly side: Side;
  readonly id: RemoteId;
  readonly key: string;
  readonly currency: CurrencyCode;
  readonly from: LocalDate;
  readonly whole: MinorAmount;
  readonly left: MinorAmount;
}

/** One change of the balance of one record. Less than zero when the balance goes up. */
export interface Use {
  readonly key: string;
  readonly date: LocalDate;
  readonly amount: MinorAmount;
}

export const keyOf = (side: Side, id: RemoteId): string => `${side}:${id}`;

const SIDES: Readonly<Record<string, Side>> = {
  invoice: 'document',
  bill: 'document',
  credit_note: 'credit',
  vendor_credit: 'credit',
  payment: 'payment',
  bill_payment: 'payment',
};

const isPosted = ({ status }: Invoice | CreditNote): boolean =>
  status === 'open' || status === 'closed';

const balanceOf =
  (side: Side) =>
  ({
    id,
    issueDate,
    currency,
    total,
    balance,
  }: Invoice | CreditNote): Balance => ({
    side,
    id,
    currency,
    key: keyOf(side, id),
    from: issueDate,
    whole: total,
    left: balance,
  });

/** Every record that counts, with what it began with. */
const balancesOf = (source: PastSource): readonly Balance[] => [
  ...source.documents.filter(isPosted).map(balanceOf('document')),
  ...source.credits.filter(isPosted).map(balanceOf('credit')),
  ...source.payments
    .filter(({ status }) => status === 'posted')
    .map(({ id, date, currency, amount, unallocated }) => ({
      side: 'payment' as const,
      id,
      currency,
      key: keyOf('payment', id),
      from: date,
      whole: amount,
      left: unallocated,
    })),
];

/** The days on which the records began. */
type Days = ReadonlyMap<string, LocalDate>;

/** The last of the days. A use counts from when both of its records are there. */
const lastOf = (days: readonly (LocalDate | undefined)[], first: LocalDate) =>
  days.reduce<LocalDate>(
    (last, one) => (one !== undefined && one > last ? one : last),
    first,
  );

/** A credit used on a document: both go down. */
const usesOfCredit = (
  { id, issueDate, allocations }: CreditNote,
  days: Days,
): readonly Use[] =>
  allocations.flatMap(({ documentId, amount, date }) => {
    const document = keyOf('document', documentId);
    const on = lastOf([date, days.get(document)], issueDate);
    return [
      { key: document, date: on, amount },
      { key: keyOf('credit', id), date: on, amount },
    ];
  });

/** A payment used on a document: both go down. A credit used in it pays for more of the documents. */
const usesOfPayment = (
  { id, date: paidOn, allocations }: Paid,
  days: Days,
): readonly Use[] =>
  allocations.flatMap(({ documentType, documentId, amount, date }) => {
    const side = SIDES[documentType];
    const own = keyOf('payment', id);
    if (side === undefined) {
      return [{ key: own, date: lastOf([date], paidOn), amount }];
    }
    const other = keyOf(side, documentId);
    const on = lastOf([date, days.get(other)], paidOn);
    return [
      { key: other, date: on, amount },
      { key: own, date: on, amount: side === 'credit' ? -amount : amount },
    ];
  });

/** What a refund paid back of a credit or a payment. */
const usesOfRefund = (
  { date, allocations }: PaidBack,
  days: Days,
): readonly Use[] =>
  allocations.flatMap(({ documentType, documentId, amount }) => {
    const side = SIDES[documentType];
    if (side === undefined) {
      return [];
    }
    const key = keyOf(side, documentId);
    return [{ key, date: lastOf([days.get(key)], date), amount }];
  });

/** Every use of a record, by the key of the record. */
function usesOf(
  source: PastSource,
  days: Days,
): ReadonlyMap<string, readonly Use[]> {
  const uses = [
    ...source.credits.filter(isPosted).flatMap(one => usesOfCredit(one, days)),
    ...source.payments
      .filter(({ status }) => status === 'posted')
      .flatMap(one => usesOfPayment(one, days)),
    ...source.refunds
      .filter(({ status }) => status === 'posted')
      .flatMap(one => usesOfRefund(one, days)),
  ];
  const byKey = new Map<string, Use[]>();
  for (const use of uses) {
    const found = byKey.get(use.key);
    if (found === undefined) {
      byKey.set(use.key, [use]);
    } else {
      found.push(use);
    }
  }
  return byKey;
}

export const sumOf = (uses: readonly Use[]): MinorAmount =>
  uses.reduce((sum, { amount }) => sum + amount, 0);

/** One record with everything that was used of it. */
export interface Used extends Balance {
  readonly uses: readonly Use[];
}

/** Every record that counts, with its uses. */
export function usedOf(source: PastSource): readonly Used[] {
  const all = balancesOf(source);
  const uses = usesOf(source, new Map(all.map(({ key, from }) => [key, from])));
  return all.map(one => ({ ...one, uses: uses.get(one.key) ?? [] }));
}

/** Whether the uses explain the balance of today. When they do not, one is missing. */
export const isExplained = ({ whole, left, uses }: Used): boolean =>
  whole - sumOf(uses) === left;
