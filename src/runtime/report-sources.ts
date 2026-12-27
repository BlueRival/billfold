import type { z } from 'zod';
import type { Clock } from '../contract/clock';
import type {
  NativeReportKind,
  NativeReportOf,
  NativeRequests,
} from '../contract/native-reports';
import type { CompanyInfo } from '../model/company';
import { createError } from '../model/errors';
import type { Capabilities } from '../model/operations';
import type { ReportBasis, ReportKind, ReportRequest } from '../model/reports';
import { err, ok } from '../model/result';
import type { Result } from '../model/result';
import type { LedgerLines, Records } from './records';
import { validate } from './validate';

// What the reports of a connection are made from, and what every report does first.

type Input = z.input<typeof ReportRequest>;
export type Asked<K extends ReportKind> = Omit<
  Extract<Input, { kind: K }>,
  'kind'
>;

/**
 * Reads a report from the vendor. It gives `undefined`, and sends nothing, when the adapter that
 * serves the company has no handler for the report.
 */
export type NativeReader = {
  readonly [K in NativeReportKind]: (
    request: NativeRequests[K],
  ) => Promise<Result<NativeReportOf<K> | undefined>>;
};

/** The records a report is computed from, and the reports the vendor computes. */
export interface ReportSources {
  readonly native: NativeReader;
  readonly company: () => Promise<Result<CompanyInfo>>;
  readonly accounts: Pick<Records<'account'>, 'all'>;
  readonly contacts: Pick<Records<'contact'>, 'all'>;
  readonly invoices: Pick<Records<'invoice'>, 'all'>;
  readonly creditNotes: Pick<Records<'credit_note'>, 'all'>;
  readonly payments: Pick<Records<'payment'>, 'all'>;
  readonly bills: Pick<Records<'bill'>, 'all'>;
  readonly vendorCredits: Pick<Records<'vendor_credit'>, 'all'>;
  readonly billPayments: Pick<Records<'bill_payment'>, 'all'>;
  readonly refunds: Pick<Records<'refund'>, 'all'>;
  readonly vendorRefunds: Pick<Records<'vendor_refund'>, 'all'>;
  readonly ledgerLines: Pick<LedgerLines, 'all'>;
}

export interface ReportSettings {
  readonly capabilities: Capabilities;
  readonly clock: Clock;
}

export interface Context {
  readonly sources: ReportSources;
  readonly settings: ReportSettings;
}

/** The basis of a report whose request names none. */
export const COMPUTED: ReportBasis = 'accrual';

/** Every item, or the first failure. */
export async function collect<T>(
  items: AsyncGenerator<Result<T>, void, undefined>,
): Promise<Result<readonly T[]>> {
  const found: T[] = [];
  for await (const item of items) {
    if (!item.ok) {
      return item;
    }
    found.push(item.value);
  }
  return ok(found);
}

/** The request, checked, when the connection lists the report and its basis. */
export function permit<
  T extends { readonly kind: ReportKind; readonly basis?: ReportBasis },
  I,
>(schema: z.ZodType<T, I>, asked: I, capabilities: Capabilities): Result<T> {
  const checked = validate(schema, asked);
  if (!checked.ok) {
    return checked;
  }
  const { kind, basis = COMPUTED } = checked.value;
  const listed = capabilities.reports[kind]?.basis ?? [];
  return listed.includes(basis) ? checked : err(createError('unsupported'));
}
