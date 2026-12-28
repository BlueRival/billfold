# Architecture

## 1. Packages and folders

Core is the npm package `@billfold/server`, with `package.json` at the root of this repository. The npm package `billfold`,
in `pointer/`, holds no code: it depends on `@billfold/server` and hands on its three entry points, so there is one copy of
core whichever name a host imports. Nothing in this project imports `billfold`. Each connector is its own npm package, `@billfold/<id>`, in its own repository, `BlueRival/billfold-<id>-connector` (`build-and-test.md` section 11).
A host installs core and only
the connectors it uses.

| Import | Where | Contents |
|---|---|---|
| `@billfold/server` | `src` | Unified model (schemas and types), runtime (connecting, signing in, credential refresh, HTTP, limits, retries, pagination), computed reports. |
| `@billfold/server/connector` | `src/contract` | The connector contract, for people who write connectors. |
| `@billfold/server/testkit` | `src/testkit` | Mock fetch, fake clock, fixture loader, the connector contract suite and the client suite, all on mocked answers, so third parties can build and verify their own connectors. |
| `@billfold/quickbooks` | `billfold-quickbooks-connector` | Connector for QuickBooks Online. |
| `@billfold/xero` | `billfold-xero-connector` | Connector for Xero. |
| `@billfold/sage-intacct` | `billfold-sage-intacct-connector` | Connector for Sage Intacct (REST API). |
| `@billfold/zoho-books` | `billfold-zoho-books-connector` | Connector for Zoho Books. |
| `@billfold/freshbooks` | `billfold-freshbooks-connector` | Connector for FreshBooks. |
| `@billfold/netsuite` | `billfold-netsuite-connector` | Connector for Oracle NetSuite (REST web services and SuiteQL). |

The only runtime dependency of core is `zod`. A connector has `zod` as a dependency and `@billfold/server` as a peer
dependency, so a host has one copy of core. Core never imports a connector or the testkit. Connectors import core only
through its two entry points, and never import each other. Lint enforces both.

The routes of a sign-in, a store for the sign-ins and their refreshing are optional packages beside core, designed in
`auth.md`. Core never imports them.

`test/consumer/` holds small files that import the built package by its name, with `import` and with `require`. They
test the packaging.

## 2. Layers inside core

Lower layers never import higher ones.

1. `model/`: zod schemas and inferred types of the unified model, primitives (ids, money, decimals, dates), the
   error model, the result type. No I/O. Pure.
2. `contract/`: the connector interface, manifest schema, auth interfaces, request and response types connectors
   use. Types and schemas only.
3. `runtime/`: HTTP client, retry policy, limiter, clock, ids, logger, sign-in, credential refresh, connection handle,
   pagination.
4. `reports/`: pure functions that compute financial statements from unified data.
5. `index.ts`: the public API. The functions `connect`, `startSignIn`, `finishSignIn`, `revokeSignIn` and
   `createLimiter`, the money helpers `toMinorUnits` and `fromMinorUnits`, and the exported types and schemas. No default
   export.

## 3. The public interface

Billfold is a stateless module. It is code only: no storage, no setup call, no library instance, no registry, and nothing
happens on import. It exports plain functions by name. The host owns its customers, their settings and every saved
record.

### 3.1 Connecting

```ts
import * as billfold from '@billfold/server';
import { xero } from '@billfold/xero';
import { quickbooks } from '@billfold/quickbooks';

const connectors = { xero, quickbooks };   // the host's own table, so that a saved name can pick a connector

const opened = await billfold.connect({
  connector: connectors[row.connector],
  options: row.options,           // what this connector needs, for example a client id and a client secret
  credentials: row.credentials,   // the text that finishSignIn returned
  companyId: row.companyId,       // one of the companies that finishSignIn returned
  updateCredentials,              // section 3.3
  limits,                         // optional; replaces the connector's own limit rules
  limiter,                        // optional; defaults to a limiter of this handle's own (section 4.3)
  fetch,                          // optional; defaults to globalThis.fetch
  clock,                          // optional; defaults to the system clock
  logger,                         // optional; defaults to no-op
  onRequest,                      // optional; section 8
});
```

- `connect` returns `Result<Connection>`. A `Connection` is a handle to one company at one vendor.
- `connect` checks the options, refreshes the credentials when they need it, and looks at the company to find out what it
  can do (`connector-contract.md` section 3). So it sends requests, and a host that makes several calls keeps the
  handle and uses it again.
- What a handle holds in memory (the current access token, the company's capabilities, its limiter) belongs to that
  handle. Nothing is kept in the module. There is nothing to close.
- Errors: `config_invalid` when the connector refuses the options, with the name of each wrong option in `issues`;
  `auth_required` when the user must sign in again, or when the credentials came from another connector; `not_found` when
  the credentials do not reach that company.
- A host can build one settings form for every connector from `connector.configFields` and `connector.manifest.name`
  (`connector-contract.md` section 1).

### 3.2 Signing in

```ts
const started = await billfold.startSignIn({ connector, options, access: 'read_write', redirectUri, state });
// { url, session }: the host keeps session and sends the user to url

const finished = await billfold.finishSignIn({ connector, options, session, callbackParams });
// { credentials, companies }: the host saves credentials and the company the user chose

await billfold.revokeSignIn({ connector, options, credentials });

// Where connector.manifest.appSignIn is true, instead of the first two, with no user and no browser:
const signedIn = await billfold.signInAsApp({ connector, options, access: 'read_write' });
// { credentials, companies }, the same as finishSignIn gives
```

- Each returns a `Result`. Each also takes the optional `fetch`, `clock`, `logger` and `onRequest` of `connect`.
- `session` is text that only Billfold reads. The host keeps it on its server with the signed-in user's session, because it
  holds the PKCE verifier. It is valid for one hour and for the connector it was made with; otherwise `finishSignIn` returns
  `validation_failed`.
- `credentials` is text that only Billfold reads. It is a secret, and the docs tell hosts to encrypt it. It holds a number
  for its own layout, so a later release can read what an earlier one returned.
- `companies` lists every company the sign-in reaches, as `{ companyId, name? }`. Some vendors reach one company per
  sign-in and others reach several. The host handles both the same way. When there is no company, `finishSignIn` returns
  `not_found`.
- Several connections can use the credentials of one sign-in. The host then saves the credentials once and shares them,
  because a refresh by one connection replaces them for all.
- To reach a company that was added later, the user signs in again.
- `state` is created and checked by the host. Billfold passes it through and never decides CSRF policy.
- `access` is `read` or `read_write`. The connector asks the vendor for the matching permissions, and `capabilities()`
  leaves out what the access does not allow.
- `signInAsApp` signs the app in with its own keys, which an administrator of the company has allowed at the vendor. What
  it gives is used like any other sign-in. Where a user has to sign in, it returns `unsupported`.
- `revokeSignIn` ends the sign-in at the vendor. Where the vendor has no way to do that, it returns `unsupported`.

### 3.3 Refreshing credentials

Access tokens expire, and several vendors replace the refresh token too: the old one dies when a new one is issued
(QuickBooks Online every 24 hours, FreshBooks on every refresh, NetSuite public clients). New credentials must be saved, and
two servers must not refresh the same credentials at once. Both need the host's database, so the host gives `connect` one
function that does both:

```ts
const updateCredentials = (refresh) =>
  db.lockRow(row.id, async (saved) => {
    const next = await refresh(saved.credentials);   // unchanged if still valid
    await saved.update({ credentials: next });
    return next;
  });

type UpdateCredentials = (refresh: (saved: SavedCredentials) => Promise<SavedCredentials>) =>
  Promise<SavedCredentials | undefined>;
```

`updateCredentials` is required. The host's function takes a lock on the saved credentials, reads them, calls `refresh`,
saves what it returns, and returns the same text. `db` is the host's own code.

What Billfold does:

1. When the access token has more than 120 seconds left, the handle uses it and calls nothing.
2. Otherwise it calls `updateCredentials`. Within one handle, at most one such call runs at a time, and other calls wait
   for the same promise.
3. Inside, `refresh` looks at the saved text it was given. When another server has already refreshed it, `refresh` returns
   it unchanged and sends nothing. Otherwise it calls the vendor once and returns the new text.
4. `refresh` never throws and always returns text that is right to save. When the vendor refuses or cannot be reached, it
   returns what it was given, and the call that needed the token returns `auth_required` or a retryable error.
5. After a `401` the handle does the same, with one difference: `refresh` asks the vendor for a new token when the saved
   text is the one that got the `401`, even if it has not expired.
6. When `updateCredentials` throws, the call returns `unavailable` and the failure is logged. New credentials may then be
   lost, and the user may have to sign in again. No design can rule this out, since the vendor and the host's database
   cannot commit together.

7. When `updateCredentials` returns `undefined`, the saved sign-in is gone, and the call returns `auth_required`.

`refresh` takes at most 20 seconds. The docs tell hosts that their lock must last longer than that.

A host that keeps sign-ins alive by itself has two more functions:

- `refreshSignIn({ connector, options, updateCredentials })` does steps 2 to 7 without opening a company.
- `signInEndsAt(credentials)` says when a saved sign-in ends if nobody uses it. It is `undefined` when the accounting
  system names no end.

### 3.4 The connection handle

```ts
const page = await books.invoices.list({ modifiedSince, pageSize: 100 });
for await (const invoice of books.invoices.all({ modifiedSince })) { /* invoice is a Result<Invoice> */ }
const created = await books.invoices.create(newInvoice);
const caps = books.capabilities();
const pl = await books.reports.profitAndLoss({ from: '2026-01-01', to: '2026-06-30', basis: 'accrual' });
```

- Every object type has the same operation set: `list`, `all` (async iterator over every page), `get`, `create`,
  `update`, `void`, `delete`, `listDeleted`. `capabilities()` says beforehand what this
  connection can do, down to the field, and anything outside it returns `unsupported` (`unified-model.md` section 8).
- Every object type also has `attachments`, the files of one record: `list`, `all`, `download`, `add` and `remove`
  (`unified-model.md` section 8.1).
- `all` yields a `Result` for each record. An error is the last thing it yields.
- Every call takes an optional last argument with a `signal` (an `AbortSignal`), for example
  `books.invoices.get(id, { signal })`. For `update`, `void` and `delete` it is the same argument as `expectedVersion`.
  When the signal aborts, the call stops waiting (for the limiter, a retry delay or the response) and returns
  `aborted`. A call whose signal has already aborted returns `aborted` and sends nothing. A write that was already
  sent may still have been made; `aborted` does not say it was not.
- `create` takes a `key` in the same argument, for example `books.invoices.create(newInvoice, { key })`. The host can then
  send it again after a lost answer without a second record (`unified-model.md` section 8).
- Each request times out after 30 seconds, unless the connector sets its own time for that request. A host changes the
  30 seconds with `timeoutMs` in the `connect` arguments. A request that times out is retried under core's policy, and
  the call returns `timeout` when the retries are used up. Core stops waiting at the limit, and when the host aborts,
  even when the `fetch` that the host supplies goes on.
- Every call validates its input with the unified write schema before anything goes out, so plain JavaScript callers
  get the same protection as TypeScript callers. Invalid input returns `validation_failed` with paths.
- Every value a connector returns is validated against the unified read schema before the host sees it. A failure
  returns `response_invalid`. That is a connector bug or a vendor change, and it is logged at error level with the
  path.

### 3.5 The handle never says which connector it has

The measure of success: for any correctly written host, the arguments of `connect` can be swapped for those of any other
connector, at any time, and the code that uses the handle works fully with whatever part of the interface the new system
supports, with no change.

- Only the arguments of `connect` and the sign-in functions name a connector. Its options may be unique to it.
- Nothing a function or a handle returns says which connector it has: not a record, an error, an `onRequest` event or
  `Capabilities`. Ids, `session` and `credentials` are opaque. A test proves it per connector (`connector-contract.md`
  section 10).
- What a system cannot do is a value in `Capabilities` and an `unsupported` error, in accounting terms.
- A host that needs to know which connector it has, in order to use a handle, has found a defect in Billfold.

A swap changes no code, but a customer's books in the new system are another company, with their own sign-in and their own
ids. The old credentials return `auth_required`, and nothing is sent. The host does what it does for any `auth_required`:
it signs the user in again. When the host saves another connector or another company, it drops the record ids it stored for
the old one and reads the records again.

## 4. HTTP, retries, limits

### 4.1 Who does what

- The connector builds each vendor request (method, URL, headers, body) and interprets each vendor response: it
  supplies a `classify(response)` function per adapter, and one for sign-in, that returns ok, retryable (with a delay
  if the vendor gave one), or a unified error. A request may bring its own. The vendor's language stays in the
  connector.
- Core sends the request: adds the bearer token, applies the limiter, the timeout and the abort signal, retries
  what `classify` marks retryable under core's policy, records `onRequest` metrics, and turns network failures into
  `unavailable` or `timeout`.

### 4.2 Retry policy (core)

- Up to 4 attempts. Delay: exponential from 500 ms, capped at 30 s, full jitter (random source injected).
- A vendor delay (`Retry-After` or equivalent) wins over the computed delay. If it is longer than 120 s, core does not
  sleep; it returns `rate_limited` or `quota_exhausted` with `retryAfterMs`, and the host decides.
- Requests are retried only when the connector marks them safe: reads always; writes only when the connector sent
  an idempotency key the vendor honors.
- A `401` on a request triggers one refresh of the credentials and one retry of the request (section 3.3).

### 4.3 Limiter

- Each adapter declares its limit rules: `{ scope: 'tenant' | 'grant' | 'app', kind: 'rate', limit,
  windowMs }` or `{ scope, kind: 'concurrency', limit }`. Daily quotas are declared for documentation and are not
  enforced by waiting; the vendor's quota response maps to `quota_exhausted`.
- The default limiter is in memory: a sliding window per rate rule and a semaphore per concurrency rule, keyed by
  connector, scope and scope id. The id of an `app` scope is a hash of the options, and the id of a `grant` scope is a
  random id that `finishSignIn` puts in the credentials. Neither is logged or shown to the host.
- Each handle has its own limiter unless the host passes one. Handles that use the same account or the same app should
  share one: the host calls `billfold.createLimiter()` once and passes the result to each `connect`.
- The limiter is an interface. A host running many processes can supply a shared one (for example backed by its
  database or cache; `site/pages/overview/examples/shared-limiter.md` has one that runs). Without it, processes do not see each other's use, and the vendor's rate-limit responses are what
  slows them down.
- `connect` takes limit rules of the host's own, because some vendors' limits depend on the customer's plan (Sage Intacct tiers,
  NetSuite licenses). The host passes values it was given and never works them out from the system.
- A request waiting for the limiter respects its abort signal and its timeout.

### 4.4 Clock, ids, randomness

The clock (`now`, `sleep(ms, signal)`), the id source and the random source are injected. Tests use the fake clock
from the testkit and never wait in real time.

## 5. Pagination and sync

- A connector's `list` returns `{ items, nextCursor? }`. The cursor is an opaque string the connector encodes (page
  number, offset, vendor token).
- Core's `all()` loops until there is no cursor. A cursor that repeats, or more pages than `maxPages` (default
  10,000), ends the loop with error `internal`, so a vendor bug cannot loop forever.
- `modifiedSince` contract: the result includes every record changed at or after that instant, and may include
  older ones. A connector widens the filter to the vendor's precision (for example a whole day) rather than miss
  records. Hosts upsert by id.
- A host starts each sync with `modifiedSince` 5 minutes before the start of the last one, never with the newest `updatedAt`
  it has. A vendor's list can be behind its own writes for a moment, and nothing in the answer says so. One live run against
  Xero, on 2026-12-22, had lists that gave a record as it was before its update. How long they were behind was not recorded,
  and the cause is not proven (#187), so the 5 minutes are a margin, not a measured limit. Core cannot do this: it keeps
  nothing between calls, and reading each record again by its id would cost a call for every one.
- Each object's capability says whether modified-since is `reliable`, `best_effort` (vendor documents cases that do
  not update the timestamp), or `none`.
- `listDeleted({ since })` returns `{ id, deletedAt? }` records where the vendor exposes deletions. Where it does not,
  the capability is absent and hosts reconcile with a full list.

## 6. Reports

Two sources, chosen per report and per connector:

- `native`: the connector calls the vendor's report API and returns a balance per account (connector-contract.md
  section 5). Core checks that each balance is for one account of the chart, then lays the report out.
- `computed`: core computes the report from unified data the connector supplies (accounts, ledger lines, open
  documents, company info), with pure functions in `reports/`.

Both sources meet in one value: the chart of accounts and a balance per account (`reports/balances.ts`). Core lays every
trial balance, profit and loss and balance sheet out from it, so the host gets the same layout and rules whichever
source made it. The host does not choose and is not told.

Core uses the native source when the adapter has a handler for the report, for every basis the adapter lists for it.
Without a handler, core computes: every report on the accrual basis, and the trial balance, the profit and loss and the
balance sheet on the cash basis too, where the adapter lists it. Native handlers exist for
the trial balance, the profit and loss, the balance sheet and the two aged reports. The general ledger is always
computed. An aged report from a handler is laid out by core the same way as a computed one: the default buckets, a row
per contact named from the contact list, in name order, and totals that core adds up.

Computation rules:

- Trial balance: sum debits and credits per account over all ledger lines with date on or before `asOf`.
- Profit and loss: revenue and expense accounts, lines with date in `[from, to]`, grouped by account type in a fixed
  order (income, cost of sales, expense, other income, other expense).
- Balance sheet: asset, liability and equity accounts as of `asOf`, plus retained earnings (net income of all fiscal
  years before the one containing `asOf`) and current year earnings, using the company's fiscal year start.
- General ledger: per account, opening balance before `from`, lines in range, closing balance.
- Cash basis: the same computation, from another ledger. The ledger lines of an invoice, a bill, a credit note or a vendor
  credit count only in the share of its total that was used, on the day of each use; every other line stays as it is.
  - The uses are those of the aging of a past day (below). A document paid by half counts by half, its tax too.
  - A payment takes from the receivable what it pays, and the share of the document puts the same there. So nothing that is
    still owed is left, and money paid in advance stays as an amount below zero on the receivable or payable account.
  - A journal entry counts in full on its own day, whatever its accounts are.
  - Shares are rounded so that the whole document is reached with the last use. The cents of the rounding go on the largest
    line, so the ledger balances after every use.
  - A document of nothing counts on its own day. A void document never counts.
  - The ledger is read from 1900-01-01, since a document can be paid long after its day.
  - The report is `response_invalid` when a line of a document names no document that is there, when the lines of a document
    are not all there or do not balance, and when the uses do not explain its balance of today.
- Aging: from what is open for each contact on the day. Receivables age open invoices from their due date, less
  the balance of open credit notes from their issue date and the unallocated part of posted payments from their date.
  Payables do the same with bills, vendor credits and bill payments. A system without credit notes or vendor credits says so in
  `absent`, and the report is made without them. A contact with nothing in any bucket is left out;
  one with only credit shows negative amounts. Where `ledgerCurrencies` is `home_only`, records in another currency are
  left out; elsewhere one without an exchange rate makes the report `response_invalid`. Draft and void documents count for nothing. Today is the date in the company's time zone, or in UTC when the company has none or one the runtime does not
  know. An aged report with a handler is made for any day. `capabilities().reports[kind].anyDay` says which reports are:
  true for every report but an aged report without a handler, where the adapter says it, and false when it does not.
- Aging of a past day: a record gives only its balance of today. So core takes the whole amount of each document, credit
  and payment that was there on the day, less the uses of it up to that day. The uses are the allocations of credits and
  payments, and the refunds. A use counts from its own day, and never before both of its records are there; without a day
  of its own it counts from the later of the two. When the uses of a record do not add up to its balance of today,
  something is missing whose day core cannot know, and the report is `response_invalid`. A void record counts for
  nothing on any day. Balances are valued at the rate of their record, as they are for today. A day to come gives
  `unsupported`, and so does a past day where `anyDay` is false.
- A report that needs all history (trial balance, balance sheet, the opening balances of the general ledger) reads the
  ledger from 1900-01-01. QuickBooks Online accepts that date (sandbox, 2026-12-19). If a vendor refuses or slows down
  on dates that old, `Capabilities` gets a generic earliest ledger date, decided in this spec first.
- All computed amounts are in the company's home currency, from the ledger lines' home amounts.

Correctness check: the required cases of the computed reports (`build-and-test.md`) have amounts worked out by hand, and
run on mocked ledger lines.

## 7. Errors

Expected outcomes return `Result<T>`:

```ts
type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: BillfoldError };
```

`BillfoldError` and its codes are in `unified-model.md` section 9. Throws are reserved for:

- `BillfoldUsageError`: the caller broke a rule the types state (for example a
  `connector` that is not one).
- Bugs. Core catches nothing it cannot classify.

## 8. Logging and request events

- Logger: `debug`, `info`, `warn`, `error`, each `(event: string, fields: Readonly<Record<string, string | number |
  boolean>>)`. Events are stable snake_case names (for example `credentials_refresh_failed`).
- `onRequest({ operation, outcome, attempt, durationMs })` for metrics. The host passes a function per handle, so it knows
  which connection an event belongs to. `outcome` is `ok` or
  an error code.
- The log is the one place for a vendor's own facts, for a person who has to find a fault: the HTTP status, the vendor's
  error code, the connector id and the adapter id, at `debug`. The vendor's message text is not logged, since it can repeat customer data.
  Nothing in the log is part of the interface, and the docs say not to build on it.
- `onRequest` is not awaited. When it fails, the failure is logged and the data call goes on.

## 9. Webhooks

A webhook is a request that the accounting system sends to the host when a record changes.

```ts
const read = await billfold.readWebhook({
  connector,
  options,
  secret,                         // what the system signs with; the host stores it like the options
  headers: request.headers,
  query: request.query,           // optional
  body: rawBody,                  // the bytes as they arrived, never parsed and written again
});
// { reply: { status, body }, changes: [{ companyId, types: ['invoice', 'bill'] }] }
```

- The host answers the request with `reply`, always, and right away: the systems wait 3 to 10 seconds. The work that
  `changes` asks for comes after the answer. When the result is an error, the host answers with status 500, and the
  system sends the webhook again.
- A webhook that the system did not send, because its signature is not right, gives `reply.status` 401 and no `changes`.
- `changes` says which types of records changed in which company, and nothing else: no id, no time, no kind of change. A
  webhook can be late, lost, sent twice or out of order, some systems say only that many records changed, and some do not
  say whether it was an invoice or a bill. The host reads the types again with `modifiedSince` and `listDeleted`, which
  is right in each of those cases. Where a type has no `modifiedSince`, it reads the whole list.
- Webhooks can be missed, so a host also syncs on a schedule. `ObjectCapabilities.webhooks` says for which types the system
  can send any.
- One webhook can be about several companies, and about companies that the host no longer keeps.
- `secret` is not one of the connector's options, because some systems have one for each address or each company.
- `secret` can be a list, for a system that has one for each registration: a webhook is read with the one that it was signed
  with. The list can be empty as long as nothing is confirmed.
- `readWebhook` sends nothing and keeps nothing. A system that asks for a proof of the address gets it in `reply.body`, or
  through `confirm` (below).

Webhooks are turned on in the developer portal of the system, or through the connection when `capabilities().webhookSetup`
is true:

```ts
await connection.webhooks.turnOn({ address: 'https://example.com/webhooks/company-1' });

// In the handler of that address, after `readWebhook` and after the answer with `reply`:
if (read.value.confirm) {
  const { companyId, code } = read.value.confirm;
  const confirmed = await connectionTo(companyId).webhooks.confirm({ code });
  // Add confirmed.value.secret to the secrets that are stored for this address.
}

await connection.webhooks.turnOff({ address: 'https://example.com/webhooks/company-1' });
```

- `turnOn` asks for a webhook of every type that has `webhooks` in the capabilities. Called again, it asks for what is
  missing, and has the system send the code again for what was not confirmed. So a call that failed halfway is repeated.
- `confirm` in what `readWebhook` gives is a question of the system, whether the address is the host's. There can be several
  for one `turnOn`, each with a secret of its own. Nobody signs that request. A false code is refused by the system when
  `webhooks.confirm` sends it, so its secret is never stored. The code can hold the secret, so the host does not log it.
- A secret that was lost is replaced by `turnOff` and then `turnOn`.
- None of the three changes the books, so a connection that may only read has them too.
