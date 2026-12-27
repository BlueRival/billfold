import type { Clock } from '../contract/clock';
import type { NativeAging, ReportRequestOf } from '../contract/native-reports';
import type { CompanyInfo } from '../model/company';
import { createError } from '../model/errors';
import type { ObjectType } from '../model/operations';
import type { LocalDate, RemoteId } from '../model/primitives';
import { ReportRequest } from '../model/reports';
import type { AgedReport } from '../model/reports';
import { err, ok } from '../model/result';
import type { Result } from '../model/result';
import { agedFromVendor, agedReport } from '../reports/aging';
import type { AgingSource } from '../reports/aging';
import { openOn } from '../reports/past-aging';
import type { PastSource } from '../reports/past-aging';
import { collect, permit } from './report-sources';
import type {
  Asked,
  Context,
  ReportSettings,
  ReportSources,
} from './report-sources';

// The two aged reports of a connection (architecture.md section 6).

const [, , , , RECEIVABLES, PAYABLES] = ReportRequest.options;

/** What customers owe, and what the company owes. */
export interface AgedReports {
  agedReceivables(
    request: Asked<'aged_receivables'>,
  ): Promise<Result<AgedReport>>;
  agedPayables(request: Asked<'aged_payables'>): Promise<Result<AgedReport>>;
}

/** Today in the time zone of the company, or in UTC when it has none that is known. */
function today(company: CompanyInfo, clock: Clock): string {
  const zone = company.timeZone ?? 'UTC';
  const known = Intl.supportedValuesOf('timeZone').includes(zone);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: known ? zone : 'UTC',
  }).format(clock.now());
}

/** The names of all contacts, archived ones too. */
async function namesOf(
  sources: ReportSources,
): Promise<Result<ReadonlyMap<RemoteId, string>>> {
  const contacts = await collect(
    sources.contacts.all({ includeArchived: true }),
  );
  return contacts.ok
    ? ok(new Map(contacts.value.map(({ id, name }) => [id, name])))
    : contacts;
}

type Documents = ReportSources['invoices'] | ReportSources['bills'];

interface AgedRequest {
  readonly kind: AgedReport['kind'];
  readonly asOf: LocalDate;
}

type AgedKind = AgedReport['kind'];

/** Every item of one list. */
interface Listed<T> {
  readonly all: () => AsyncGenerator<Result<T>, void, undefined>;
}

/** The lists that core ages: what is owed, what is credited, what is paid, and what is paid back. */
interface OpenLists {
  readonly documents: Documents;
  readonly credits: Listed<PastSource['credits'][number]>;
  readonly creditType: ObjectType;
  readonly payments: Listed<PastSource['payments'][number]>;
  readonly refunds: Listed<PastSource['refunds'][number]>;
  readonly refundType: ObjectType;
}

/** Where an aged report comes from: the vendor, or else the open lists. */
interface AgingSources<K extends AgedKind> extends OpenLists {
  readonly native: (
    request: ReportRequestOf<K>,
  ) => Promise<Result<NativeAging | undefined>>;
}

type OpenItems = Pick<AgingSource, 'documents' | 'credits' | 'payments'>;

/** Every item of a list, or none when the system does not have such records. */
const collectOf = async <T>(
  list: Listed<T>,
  isAbsent: boolean,
): Promise<Result<readonly T[]>> =>
  isAbsent ? ok([]) : await collect(list.all());

/** Every item of the lists of documents, credits and payments, or the first failure. */
async function recordsOf(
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

/** What was open on a day in the past. */
async function openBefore(
  lists: OpenLists,
  absent: readonly ObjectType[],
  day: LocalDate,
): Promise<Result<OpenItems>> {
  const records = await recordsOf(lists, absent);
  if (!records.ok) {
    return records;
  }
  const refunds = await collectOf(
    lists.refunds,
    absent.includes(lists.refundType),
  );
  return refunds.ok
    ? openOn({ ...records.value, refunds: refunds.value }, day)
    : refunds;
}

/** What is open today, or was open on a day before when the records of the connection say so. */
async function openAt(
  { capabilities, clock }: ReportSettings,
  {
    request,
    company,
  }: { readonly request: AgedRequest; readonly company: CompanyInfo },
  lists: OpenLists,
): Promise<Result<OpenItems>> {
  const { asOf, kind } = request;
  const { absent = [], reports } = capabilities;
  const now = today(company, clock);
  if (asOf === now) {
    return await recordsOf(lists, absent);
  }
  return asOf < now && reports[kind]?.anyDay === true
    ? await openBefore(lists, absent, asOf)
    : err(createError('unsupported'));
}

/** Ages what is open on the day. */
async function computedAging(
  { sources, settings }: Context,
  request: AgedRequest,
  lists: OpenLists,
): Promise<Result<AgedReport>> {
  const company = await sources.company();
  if (!company.ok) {
    return company;
  }
  const found = await openAt(
    settings,
    { request, company: company.value },
    lists,
  );
  if (!found.ok) {
    return found;
  }
  const names = await namesOf(sources);
  return names.ok
    ? agedReport({
        ...request,
        ...found.value,
        currency: company.value.homeCurrency,
        names: names.value,
      })
    : names;
}

/** Lays out the aging the vendor made, for any day. */
async function vendorAging(
  { sources }: Context,
  request: AgedRequest,
  given: NativeAging,
): Promise<Result<AgedReport>> {
  const company = await sources.company();
  if (!company.ok) {
    return company;
  }
  const names = await namesOf(sources);
  return names.ok
    ? agedFromVendor({
        ...request,
        currency: company.value.homeCurrency,
        contacts: given.contacts,
        names: names.value,
      })
    : names;
}

/** The aging the vendor makes, or else the aging core computes. */
async function aged<K extends AgedKind>(
  context: Context,
  request: Result<ReportRequestOf<K>>,
  from: AgingSources<K>,
): Promise<Result<AgedReport>> {
  if (!request.ok) {
    return request;
  }
  const given = await from.native(request.value);
  if (!given.ok) {
    return given;
  }
  return given.value === undefined
    ? await computedAging(context, request.value, from)
    : await vendorAging(context, request.value, given.value);
}

/** What customers owe and what they have in credit. */
const receivable = (sources: ReportSources): OpenLists => ({
  documents: sources.invoices,
  credits: sources.creditNotes,
  creditType: 'credit_note',
  payments: sources.payments,
  refunds: sources.refunds,
  refundType: 'refund',
});

/** What the company owes vendors and what it has in credit with them. */
const payable = (sources: ReportSources): OpenLists => ({
  documents: sources.bills,
  credits: sources.vendorCredits,
  creditType: 'vendor_credit',
  payments: sources.billPayments,
  refunds: sources.vendorRefunds,
  refundType: 'vendor_refund',
});

/** The two aged reports: from the vendor when it ages, else from what is open. */
export function agedReports(context: Context): AgedReports {
  const { sources, settings } = context;
  const { capabilities } = settings;
  return {
    agedReceivables: async value =>
      await aged(
        context,
        permit(
          RECEIVABLES,
          { ...value, kind: 'aged_receivables' },
          capabilities,
        ),
        { native: sources.native.aged_receivables, ...receivable(sources) },
      ),
    agedPayables: async value =>
      await aged(
        context,
        permit(PAYABLES, { ...value, kind: 'aged_payables' }, capabilities),
        { native: sources.native.aged_payables, ...payable(sources) },
      ),
  };
}
