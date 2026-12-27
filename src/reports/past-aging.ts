import type { CreditNote, Invoice } from '../model/documents';
import { createError } from '../model/errors';
import type { LocalDate, MinorAmount } from '../model/primitives';
import { err, ok } from '../model/result';
import type { Result } from '../model/result';
import { isExplained, keyOf, sumOf, usedOf } from './uses';
import type { OpenRecords, PastSource, Side } from './uses';

// What was open on a day in the past (architecture.md section 6). A record gives its balance of
// today only, so the balance of a past day is the whole amount less what was used of it by then.
// When the uses do not explain the balance of today, something is missing, and the report is refused.

/** What was left of each record on the day, or a failure when the uses do not explain today's balance. */
function leftOn(
  source: PastSource,
  day: LocalDate,
): Result<ReadonlyMap<string, MinorAmount>> {
  const begun = usedOf(source).filter(({ from }) => from <= day);
  return begun.every(isExplained)
    ? ok(
        new Map(
          begun.map(({ key, whole, uses }) => [
            key,
            whole - sumOf(uses.filter(({ date }) => date <= day)),
          ]),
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
