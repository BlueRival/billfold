import type { z } from 'zod';
import type {
  InFiscalYear,
  NativeBalances,
  NativeReportOf,
  ReportRequestOf,
} from '../contract/native-reports';
import type { Account } from '../model/accounts';
import type { CompanyInfo } from '../model/company';
import type { LedgerLine } from '../model/journals';
import { LocalDate } from '../model/primitives';
import { ReportRequest } from '../model/reports';
import type {
  BalanceSheet,
  GeneralLedger,
  ProfitAndLoss,
  ReportBasis,
  ReportKind,
  TrialBalance,
} from '../model/reports';
import { ok } from '../model/result';
import type { Result } from '../model/result';
import { balanceSheet, balanceSheetOf } from '../reports/balance-sheet';
import { balancesFrom } from '../reports/balances';
import type { Balances } from '../reports/balances';
import { generalLedger } from '../reports/general-ledger';
import { fiscalYearStart, ledgerOf } from '../reports/ledger';
import type { Ledger } from '../reports/ledger';
import { profitAndLoss, profitAndLossOf } from '../reports/profit-and-loss';
import { trialBalance, trialBalanceOf } from '../reports/trial-balance';
import { cashLines } from '../reports/cash-ledger';
import { everythingOf, payable, receivable } from './open-lists';
import { agedReports } from './aged-reports';
import type { AgedReports } from './aged-reports';
import { COMPUTED, collect, permit } from './report-sources';
import type {
  Asked,
  Context,
  ReportSettings,
  ReportSources,
} from './report-sources';

// The reports of a connection (architecture.md sections 3.4 and 6). A report that the adapter
// reads from its vendor is laid out from what the vendor gives. Every other report is computed
// from the records of the connection.

const [PL, SHEET, TRIAL, GL] = ReportRequest.options;

/** The financial reports of one company. A report the connection cannot make gives `unsupported`. */
export interface Reports extends AgedReports {
  trialBalance(request: Asked<'trial_balance'>): Promise<Result<TrialBalance>>;
  profitAndLoss(
    request: Asked<'profit_and_loss'>,
  ): Promise<Result<ProfitAndLoss>>;
  balanceSheet(request: Asked<'balance_sheet'>): Promise<Result<BalanceSheet>>;
  generalLedger(
    request: Asked<'general_ledger'>,
  ): Promise<Result<GeneralLedger>>;
}

/** The first day a ledger is read from when a report needs every line before a day. */
const EARLIEST = LocalDate.parse('1900-01-01');

interface Chart {
  readonly company: CompanyInfo;
  readonly accounts: readonly Account[];
}

/** The company and its whole chart of accounts, archived accounts too. */
async function readChart(sources: ReportSources): Promise<Result<Chart>> {
  const company = await sources.company();
  if (!company.ok) {
    return company;
  }
  const accounts = await collect(
    sources.accounts.all({ includeArchived: true }),
  );
  return accounts.ok
    ? ok({ company: company.value, accounts: accounts.value })
    : accounts;
}

/**
 * The lines on the cash basis. A document can be paid long after its day, so every line up to the
 * end is read, and everything that lowers what is owed.
 */
async function readCashLines(
  { sources, settings }: Context,
  { homeCurrency }: CompanyInfo,
  to: LocalDate,
): Promise<Result<readonly LedgerLine[]>> {
  const { absent = [], ledgerCurrencies } = settings.capabilities;
  const lines = await collect(sources.ledgerLines.all({ from: EARLIEST, to }));
  if (!lines.ok) {
    return lines;
  }
  const received = await everythingOf(receivable(sources), absent);
  if (!received.ok) {
    return received;
  }
  const paid = await everythingOf(payable(sources), absent);
  return paid.ok
    ? cashLines(
        lines.value,
        {
          receivable: received.value,
          payable: paid.value,
          ...(ledgerCurrencies === 'home_only' ? { onlyIn: homeCurrency } : {}),
        },
        to,
      )
    : paid;
}

/** The chart and its lines in the period, on the basis that is asked for, grouped by account. */
async function readLedger(
  context: Context,
  chart: Chart,
  { from, to, basis }: Period & { readonly basis: ReportBasis },
): Promise<Result<Ledger>> {
  const lines =
    basis === 'cash'
      ? await readCashLines(context, chart.company, to)
      : await collect(context.sources.ledgerLines.all({ from, to }));
  return lines.ok ? ledgerOf({ ...chart, lines: lines.value }) : lines;
}

/** Lays out what the vendor gave, when each balance is for an account of the chart. */
function fromNative<T, N extends NativeBalances, R>(
  chart: Chart,
  given: { readonly native: N; readonly request: T },
  layout: (balances: Balances, native: N, request: T) => R,
): Result<R> {
  const balances = balancesFrom({ ...chart, ...given.native });
  return balances.ok
    ? ok(layout(balances.value, given.native, given.request))
    : balances;
}

type NativePlan<T, R, N> = Plan<T, R> & {
  readonly read: (request: T, chart: Chart) => Promise<Result<N | undefined>>;
  readonly layout: (balances: Balances, native: N, request: T) => R;
};

/**
 * Reads the report from the vendor when the adapter can, and computes it from the ledger when it
 * cannot.
 */
async function served<
  T extends { readonly basis: ReportBasis },
  R,
  N extends NativeBalances,
>(context: Context, request: T, plan: NativePlan<T, R, N>): Promise<Result<R>> {
  const chart = await readChart(context.sources);
  if (!chart.ok) {
    return chart;
  }
  const native = await plan.read(request, chart.value);
  if (!native.ok) {
    return native;
  }
  if (native.value !== undefined) {
    const given = { native: native.value, request };
    return fromNative(chart.value, given, plan.layout);
  }
  return await computed(context, { chart: chart.value, request }, plan);
}

/** Checks the request, then reads or computes the report. */
async function statement<
  T extends { readonly kind: ReportKind; readonly basis: ReportBasis },
  I,
  R,
  N extends NativeBalances,
>(
  context: Context,
  asked: { readonly schema: z.ZodType<T, I>; readonly value: I },
  plan: NativePlan<T, R, N>,
): Promise<Result<R>> {
  const request = permit(
    asked.schema,
    asked.value,
    context.settings.capabilities,
  );
  return request.ok ? await served(context, request.value, plan) : request;
}

interface Period {
  readonly from: LocalDate;
  readonly to: LocalDate;
}

/** How a report is computed from the ledger. */
interface Plan<T, R> {
  readonly period: (request: T) => Period;
  readonly compute: (ledger: Ledger, request: T) => R;
}

/** Reads the ledger the request needs, and computes the report from it. */
async function computed<T extends { readonly basis?: ReportBasis }, R>(
  context: Context,
  { chart, request }: { readonly chart: Chart; readonly request: T },
  plan: Plan<T, R>,
): Promise<Result<R>> {
  const ledger = await readLedger(context, chart, {
    ...plan.period(request),
    basis: request.basis ?? COMPUTED,
  });
  return ledger.ok ? ok(plan.compute(ledger.value, request)) : ledger;
}

/** Checks the request, reads the ledger it needs, and computes the report from it. */
async function fromLedger<
  T extends { readonly kind: ReportKind; readonly basis?: ReportBasis },
  I,
  R,
>(
  context: Context,
  asked: { readonly schema: z.ZodType<T, I>; readonly value: I },
  plan: Plan<T, R>,
): Promise<Result<R>> {
  const request = permit(
    asked.schema,
    asked.value,
    context.settings.capabilities,
  );
  if (!request.ok) {
    return request;
  }
  const chart = await readChart(context.sources);
  return chart.ok
    ? await computed(
        context,
        { chart: chart.value, request: request.value },
        plan,
      )
    : chart;
}

const untilAsOf = ({ asOf }: { readonly asOf: LocalDate }) => ({
  from: EARLIEST,
  to: asOf,
});

const inPeriod = ({ from, to }: ReportRequestOf<'profit_and_loss'>) => ({
  from,
  to,
});

const untilTo = ({ to }: { readonly to: LocalDate }) => ({
  from: EARLIEST,
  to,
});

const layoutTrial = (
  balances: Balances,
  _native: NativeBalances,
  request: ReportRequestOf<'trial_balance'>,
): TrialBalance => trialBalanceOf(balances, request);

const layoutPeriod = (
  balances: Balances,
  _native: NativeBalances,
  request: ReportRequestOf<'profit_and_loss'>,
): ProfitAndLoss => profitAndLossOf(balances, request);

const layoutSheet = (
  balances: Balances,
  sheet: NativeReportOf<'balance_sheet'>,
  request: ReportRequestOf<'balance_sheet'>,
): BalanceSheet => balanceSheetOf({ ...sheet, balances }, request);

/** What a handler of the reports of one day is asked: the request and the start of its fiscal year. */
const onDay = <R extends { readonly asOf: LocalDate }>(
  request: R,
  { fiscalYearStartMonth, fiscalYearStartDay }: CompanyInfo,
): R & InFiscalYear => ({
  ...request,
  fiscalYearStart: fiscalYearStart(
    request.asOf,
    fiscalYearStartMonth,
    fiscalYearStartDay,
  ),
});

/** The trial balance, read from the vendor when it can, computed otherwise. */
const trialReport =
  (context: Context): Reports['trialBalance'] =>
  async value =>
    await statement(
      context,
      { schema: TRIAL, value: { ...value, kind: 'trial_balance' } },
      {
        period: untilAsOf,
        compute: trialBalance,
        read: async (request, { company }) =>
          await context.sources.native.trial_balance(onDay(request, company)),
        layout: layoutTrial,
      },
    );

/** The balance sheet, read from the vendor when it can, computed otherwise. */
const sheetReport =
  (context: Context): Reports['balanceSheet'] =>
  async value =>
    await statement(
      context,
      { schema: SHEET, value: { ...value, kind: 'balance_sheet' } },
      {
        period: untilAsOf,
        compute: balanceSheet,
        read: async (request, { company }) =>
          await context.sources.native.balance_sheet(onDay(request, company)),
        layout: layoutSheet,
      },
    );

/** The reports of the balances on one day. */
const dayReports = (
  context: Context,
): Pick<Reports, 'trialBalance' | 'balanceSheet'> => ({
  trialBalance: trialReport(context),
  balanceSheet: sheetReport(context),
});

/** The reports of what moved in a period. */
function periodReports(
  context: Context,
): Pick<Reports, 'profitAndLoss' | 'generalLedger'> {
  const { native } = context.sources;
  return {
    profitAndLoss: async value =>
      await statement(
        context,
        { schema: PL, value: { ...value, kind: 'profit_and_loss' } },
        {
          period: inPeriod,
          compute: profitAndLoss,
          read: async request => await native.profit_and_loss(request),
          layout: layoutPeriod,
        },
      ),
    generalLedger: async value =>
      await fromLedger(
        context,
        { schema: GL, value: { ...value, kind: 'general_ledger' } },
        { period: untilTo, compute: generalLedger },
      ),
  };
}

/** The reports of one company, computed from the records of its connection. */
export function createReports(
  sources: ReportSources,
  settings: ReportSettings,
): Reports {
  const context = { sources, settings };
  return {
    ...dayReports(context),
    ...periodReports(context),
    ...agedReports(context),
  };
}
