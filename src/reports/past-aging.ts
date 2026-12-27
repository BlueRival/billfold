import type { CreditNote, Invoice } from '../model/documents';
import { createError } from '../model/errors';
import type { Payment } from '../model/payments';
import type { LocalDate, MinorAmount, RemoteId } from '../model/primitives';
import type { Refund } from '../model/refunds';
import { err, ok } from '../model/result';
import type { Result } from '../model/result';

// What was open on a day in the past (architecture.md section 6). A record gives its balance of
// today only, so the balance of a past day is the whole amount less what was used of it by then.
// The uses are the allocations of credits, payments and refunds. When they do not explain the
// balance of today, something is missing, and the report is refused.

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

type Side = 'document' | 'credit' | 'payment';

/** A record that has a balance: what it began with, and what is left of it today. */
interface Balance {
  readonly key: string;
  readonly from: LocalDate;
  readonly whole: MinorAmount;
  readonly left: MinorAmount;
}

/** One change of the balance of one record. Less than zero when the balance goes up. */
interface Use {
  readonly key: string;
  readonly date: LocalDate;
  readonly amount: MinorAmount;
}

const keyOf = (side: Side, id: RemoteId): string => `${side}:${id}`;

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
  ({ id, issueDate, total, balance }: Invoice | CreditNote): Balance => ({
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
    .map(({ id, date, amount, unallocated }) => ({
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

const sumOf = (uses: readonly Use[]): MinorAmount =>
  uses.reduce((sum, { amount }) => sum + amount, 0);

/** What was left of each record on the day, or a failure when the uses do not explain today's balance. */
function leftOn(
  source: PastSource,
  day: LocalDate,
): Result<ReadonlyMap<string, MinorAmount>> {
  const all = balancesOf(source);
  const uses = usesOf(source, new Map(all.map(({ key, from }) => [key, from])));
  const begun = all.filter(({ from }) => from <= day);
  const isExplained = begun.every(
    ({ key, whole, left }) => whole - sumOf(uses.get(key) ?? []) === left,
  );
  return isExplained
    ? ok(
        new Map(
          begun.map(({ key, whole }) => {
            const used = uses.get(key) ?? [];
            return [key, whole - sumOf(used.filter(({ date }) => date <= day))];
          }),
        ),
      )
    : err(createError('response_invalid'));
}

/** The records with the balance that they had on the day. A record that was not there yet is left out. */
export function openOn(
  source: PastSource,
  day: LocalDate,
): Result<OpenRecords> {
  const found = leftOn(source, day);
  if (!found.ok) {
    return found;
  }
  const back =
    <T extends Invoice | CreditNote>(side: Side) =>
    (one: T): readonly T[] => {
      const balance = found.value.get(keyOf(side, one.id)) ?? 0;
      return balance === 0 ? [] : [{ ...one, status: 'open', balance }];
    };
  return ok({
    documents: source.documents.flatMap(back<Invoice>('document')),
    credits: source.credits.flatMap(back<CreditNote>('credit')),
    payments: source.payments.flatMap(one => {
      const unallocated = found.value.get(keyOf('payment', one.id)) ?? 0;
      return unallocated === 0 ? [] : [{ ...one, unallocated }];
    }),
  });
}
