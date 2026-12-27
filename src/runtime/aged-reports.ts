import type { Clock } from '../contract/clock';
import type { NativeAging, ReportRequestOf } from '../contract/native-reports';
import type { CompanyInfo } from '../model/company';
import { createError } from '../model/errors';
import type { Capabilities } from '../model/operations';
import type { CurrencyCode, LocalDate, RemoteId } from '../model/primitives';
import { ReportRequest } from '../model/reports';
import type { AgedReport } from '../model/reports';
import { err, ok } from '../model/result';
import type { Result } from '../model/result';
import { agedFromVendor, agedReport } from '../reports/aging';
import type { AgingSource } from '../reports/aging';
import { openOn } from '../reports/past-aging';
import { everythingOf, payable, receivable, recordsOf } from './open-lists';
import type { OpenLists } from './open-lists';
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

interface AgedRequest {
  readonly kind: AgedReport['kind'];
  readonly asOf: LocalDate;
}

type AgedKind = AgedReport['kind'];

/** Where an aged report comes from: the vendor, or else the open lists. */
interface AgingSources<K extends AgedKind> extends OpenLists {
  readonly native: (
    request: ReportRequestOf<K>,
  ) => Promise<Result<NativeAging | undefined>>;
}

type OpenItems = Pick<AgingSource, 'documents' | 'credits' | 'payments'>;

/** The records that the books hold: all, or those in the home currency when the books hold no other. */
function heldOf<T extends OpenItems>(
  { ledgerCurrencies }: Capabilities,
  home: CurrencyCode,
  records: T,
): T {
  if (ledgerCurrencies !== 'home_only') {
    return records;
  }
  const isHome = ({ currency }: { readonly currency: CurrencyCode }): boolean =>
    currency === home;
  return {
    ...records,
    documents: records.documents.filter(isHome),
    credits: records.credits.filter(isHome),
    payments: records.payments.filter(isHome),
  };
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
  const { homeCurrency } = company;
  const now = today(company, clock);
  if (asOf === now) {
    const open = await recordsOf(lists, absent);
    return open.ok ? ok(heldOf(capabilities, homeCurrency, open.value)) : open;
  }
  if (asOf > now || reports[kind]?.anyDay !== true) {
    return err(createError('unsupported'));
  }
  const all = await everythingOf(lists, absent);
  return all.ok
    ? openOn(heldOf(capabilities, homeCurrency, all.value), asOf)
    : all;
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
