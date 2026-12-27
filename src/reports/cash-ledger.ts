import { createError } from '../model/errors';
import type { LedgerLine } from '../model/journals';
import type {
  CurrencyCode,
  LocalDate,
  MinorAmount,
  RemoteId,
} from '../model/primitives';
import { err, ok } from '../model/result';
import type { Result } from '../model/result';
import { isExplained, usedOf } from './uses';
import type { PastSource, Use, Used } from './uses';

// The ledger on the cash basis (architecture.md section 6). The lines of a document or a credit
// count only in the share of it that was paid or used, on the day of each payment or use. Every
// other line stays as it is. A payment takes from the receivable what it pays, and the share of the
// document puts the same there, so nothing that is still owed is left in the ledger.

/** All records of the company that a payment, a credit or a refund is for. */
export interface CashSource {
  readonly receivable: PastSource;
  readonly payable: PastSource;
  /** The home currency, when the ledger holds nothing in another one. */
  readonly onlyIn?: CurrencyCode;
}

// The type of a ledger line, for each record that has uses.
const TYPES = {
  receivable: { document: 'invoice', credit: 'credit_note' },
  payable: { document: 'bill', credit: 'vendor_credit' },
} as const;
const SPREAD: readonly LedgerLine['sourceType'][] = [
  ...Object.values(TYPES.receivable),
  ...Object.values(TYPES.payable),
];

const isSpread = ({ sourceType }: LedgerLine): boolean =>
  SPREAD.includes(sourceType);

const signed = ({ side, homeAmount }: LedgerLine): MinorAmount =>
  side === 'debit' ? homeAmount : -homeAmount;

type Books = 'receivable' | 'payable';

/** The name that the ledger lines of a record have. */
const nameOf = (books: Books, side: 'document' | 'credit', id: RemoteId) =>
  `${TYPES[books][side]}:${id}`;

/** The amount times the share, rounded half away from zero. */
function shareOf(
  amount: MinorAmount,
  used: MinorAmount,
  whole: MinorAmount,
): MinorAmount {
  const top = BigInt(amount) * BigInt(used);
  const bottom = BigInt(whole);
  const isNegative = top < 0n !== bottom < 0n;
  const [size, by] = [top < 0n ? -top : top, bottom < 0n ? -bottom : bottom];
  const rounded = Number((size + by / 2n) / by);
  return isNegative ? -rounded : rounded;
}

/** Each line in the share, with the cents of the rounding on the largest line, so they balance. */
function sharesOf(
  amounts: readonly MinorAmount[],
  used: MinorAmount,
  whole: MinorAmount,
): readonly MinorAmount[] {
  const shares = amounts.map(amount => shareOf(amount, used, whole));
  const over = shares.reduce((sum, share) => sum + share, 0);
  const sizes = amounts.map(amount => Math.abs(amount));
  const largest = sizes.indexOf(Math.max(...sizes));
  return shares.map((share, index) =>
    index === largest ? share - over : share,
  );
}

/** The line with another day and amount. */
const lineOf = (
  line: LedgerLine,
  { date, amount }: Pick<Use, 'date' | 'amount'>,
): LedgerLine => ({
  ...line,
  date,
  side: amount < 0 ? 'credit' : 'debit',
  amount: Math.abs(amount),
  homeAmount: Math.abs(amount),
});

const byDay = (one: Use, other: Use): number =>
  Date.parse(one.date) - Date.parse(other.date);

/** The lines of one record, spread over the days on which it was paid or used. */
function spread(
  lines: readonly LedgerLine[],
  { whole, from, uses }: Used,
): readonly LedgerLine[] {
  // A record of nothing is settled when it is made.
  if (whole === 0) {
    return lines.map(line => ({ ...line, date: from }));
  }
  const amounts = lines.map(signed);
  const found: LedgerLine[] = [];
  let before = amounts.map(() => 0);
  let used = 0;
  for (const { date, amount } of uses.toSorted(byDay)) {
    used += amount;
    const now = sharesOf(amounts, used, whole);
    const last = before;
    found.push(
      ...lines.map((line, index) =>
        lineOf(line, {
          date,
          amount: (now[index] ?? 0) - (last[index] ?? 0),
        }),
      ),
    );
    before = [...now];
  }
  return found;
}

/** Whether the lines are all lines of the record: they are there, and they balance. */
const isWhole = (lines: readonly LedgerLine[]): boolean =>
  lines.length > 0 && lines.reduce((sum, line) => sum + signed(line), 0) === 0;

/** The lines of each record that is spread, by its name. */
type LinesOf = ReadonlyMap<string, readonly LedgerLine[]>;

/** The records that lines are spread for: the documents and the credits that were there on the day. */
const spreadOf = (books: Books, source: PastSource, to: LocalDate) =>
  usedOf(source).flatMap(used =>
    used.side === 'payment' || used.from > to
      ? []
      : [{ used, name: nameOf(books, used.side, used.id) }],
  );

/** Whether a record can be without lines: it comes to nothing, or the ledger does not hold it. */
const canBeWithout = (
  { whole, currency }: Used,
  { onlyIn = currency }: CashSource,
): boolean => whole === 0 || currency !== onlyIn;

/** The lines of one side of the books that belong to its records, on the cash basis. */
function spreadBooks(
  books: Books,
  lines: LinesOf,
  { source, to }: { readonly source: CashSource; readonly to: LocalDate },
): Result<readonly LedgerLine[]> {
  const found: LedgerLine[] = [];
  for (const { used, name } of spreadOf(books, source[books], to)) {
    const own = lines.get(name) ?? [];
    const isThere =
      isWhole(own) || (own.length === 0 && canBeWithout(used, source));
    if (!isExplained(used) || !isThere) {
      return err(createError('response_invalid'));
    }
    found.push(...spread(own, used));
  }
  return ok(found);
}

/** The names of all documents and credits of one side, those that count for nothing too. */
const namesOf = (
  books: Books,
  { documents, credits }: PastSource,
): readonly string[] => [
  ...documents.map(({ id }) => nameOf(books, 'document', id)),
  ...credits.map(({ id }) => nameOf(books, 'credit', id)),
];

function linesByName(lines: readonly LedgerLine[]): LinesOf {
  const found = new Map<string, LedgerLine[]>();
  for (const line of lines) {
    const name = `${line.sourceType}:${line.sourceId ?? ''}`;
    const before = found.get(name);
    if (before === undefined) {
      found.set(name, [line]);
    } else {
      before.push(line);
    }
  }
  return found;
}

/**
 * The lines of the ledger up to a day, on the cash basis. It is refused when a line names no
 * document that is there, when the lines of a document are not all there, and when its payments
 * do not explain its balance.
 */
export function cashLines(
  lines: readonly LedgerLine[],
  source: CashSource,
  to: LocalDate,
): Result<readonly LedgerLine[]> {
  const named = linesByName(lines.filter(isSpread));
  const known = new Set([
    ...namesOf('receivable', source.receivable),
    ...namesOf('payable', source.payable),
  ]);
  if ([...named.keys()].some(name => !known.has(name))) {
    return err(createError('response_invalid'));
  }
  const received = spreadBooks('receivable', named, { source, to });
  if (!received.ok) {
    return received;
  }
  const paid = spreadBooks('payable', named, { source, to });
  return paid.ok
    ? ok([
        ...lines.filter(line => !isSpread(line)),
        ...received.value,
        ...paid.value,
      ])
    : paid;
}
