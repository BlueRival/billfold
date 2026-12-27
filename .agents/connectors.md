# Connector decisions

Per-vendor decisions made for version 1. The research behind them, with source URLs, is in `vendors/`. A connector that has
its own repository holds both there, and that copy is the one to change. Every fact
below must be confirmed against the vendor's official docs before it is coded (AGENTS.md, "Read the vendor's
manual"). Items under "Unsettled" are settled by sandbox calls during that connector's milestone; until settled, the
feature that depends on one is reported as not done.

Each section names the connector's first adapter: the version, or set of versions, of the vendor's API it starts with
(`connector-contract.md` section 3).

Default limits below are starting values in each adapter. The `limits` argument of `connect` replaces them. Every option a connector needs is a
`ConfigField` (`connector-contract.md` section 1).

## 1. QuickBooks Online (`quickbooks`)

- Released from https://github.com/BlueRival/billfold-quickbooks-connector. Its `.agents/decisions.md` holds the
  decisions and what is unsettled, and its `.agents/vendor.md` the research.

## 2. Xero (`xero`)

- Released from https://github.com/BlueRival/billfold-xero-connector. Its `.agents/decisions.md` holds the
  decisions and what is unsettled, and its `.agents/vendor.md` the research.

## 3. Sage Intacct (`sage-intacct`)

- Notes: `vendors/sage-intacct-rest.md` (REST, the target), `vendors/sage-intacct.md` (legacy XML, reference only).
- API: the REST API only. The XML API is not used. First adapter: `v1`. The vendor says it supports an old version for two
  years after a new one.
- Auth: OAuth 2.0 authorization code. One company per sign-in; entity selection, when the company has
  multiple entities, is a tenant attribute. Client credentials grant comes later.
- Contacts: customers and vendors separate: `contactRoles: separate`.
- Objects: GL account, customer, vendor, item, AR invoice, AR adjustment (credit note), AR payment, AP bill, AP
  adjustment (vendor credit), AP payment, journal entry. Dimensions (department, location, class, project) map to
  tracking.
- Account classification: Intacct gives `accountType` (balance sheet or income statement), `normalBalance` and
  `closingType`. The mapping to the unified `AccountType` needs category data; until settled, accounts map to the
  coarsest correct type and the gap is listed.
- Sync: filter on `audit.modifiedDateTime` if the query service allows it (unsettled); otherwise `best_effort`.
- Reports: computed only.
- Limits: concurrency 4 per company (plan tier dependent), monthly transaction quota declared.
- Prerequisite of the first release, to settle what the documentation leaves out: a Sender ID and a sandbox company, which have cost and lead time.
  The developer console links an organization to Sage Intacct only with a Sender ID, and only customers and partners of
  Sage Intacct get one (checked 2026-12-27). Until then the connector is built on mocked answers.
- The decisions made while it was built, and the list of what only a real company can settle, are in `.agents/decisions.md`
  of its repository.
- Unsettled: refresh token rotation and lifetime; whether `modifiedDateTime` is filterable; deleted records; the ledger
  line source (journal entry lines or a GL detail export); classification mapping.

## 4. Zoho Books (`zoho-books`)

- Built, in https://github.com/BlueRival/billfold-zoho-books-connector. Its `.agents/decisions.md` holds what is decided since,
  and what a real organization has to settle.
- Notes: `vendors/zoho-books-platform.md`, `vendors/zoho-books-objects.md`.
- First adapter: `v3` (path `books/v3`).
- Auth: Zoho OAuth 2.0 authorization code. Accounts live in data centers; the callback's `accounts-server` (or the
  location parameter) picks the accounts and API domain, stored in `credentials.attributes`. One token reaches every
  organization of the user: several companies per sign-in, tenant id = `organization_id`, sent on every call. Refresh
  tokens do not rotate (`none`). The token is sent as `Zoho-oauthtoken`. Only the 8 data centers whose two addresses the vendor
  states are supported.
- Contacts: a contact is a customer or a vendor: `contactRoles: separate`.
- Objects: chart of accounts, contacts, items, taxes (read), reporting tags (tracking, read), invoices, credit notes,
  customer payments, bills, vendor credits, vendor payments, journals.
- Writes: a change sends the whole record again. The manual does not say what happens to a field that is left out.
- Reads: the lists leave out fields, so each contact, document, payment and journal takes one more call.
- Sync: `last_modified_time` filter (`best_effort`), except for items, tax rates, tracking and customer payments, which have
  none. No deleted-record feed.
- Reports: computed. Ledger lines from the account transactions endpoint per account.
- Limits: 100 per minute per organization, 5 concurrent, daily quota per plan (declared).
- Unsettled: the 17 points in the connector's `.agents/decisions.md`.

## 5. FreshBooks (`freshbooks`)

- Released from https://github.com/BlueRival/billfold-freshbooks-connector. Its `.agents/decisions.md` holds the
  decisions and what is unsettled, and its `.agents/vendor.md` the research.

## 6. Oracle NetSuite (`netsuite`)

- Notes: `vendors/netsuite.md`.
- First adapter: `v1` (record service and query service).
- API: REST web services for records, SuiteQL (through the REST query endpoint) for lists, ledger lines and deleted
  records.
- Auth: OAuth 2.0 authorization code, account-specific hosts built from the account id (a tenant attribute).
  one company per sign-in. Machine to machine (JWT bearer) comes later.
- Contacts: customers and vendors separate: `contactRoles: separate`.
- Objects: account, customer, vendor, item (read), sales tax item (read), classification, department, location
  (tracking, read), invoice, credit memo, customer payment, vendor bill, vendor credit, vendor payment, journal entry.
- Sync: `lastModifiedDate` via SuiteQL (`reliable` if confirmed). Deletes from the `DeletedRecord` table via SuiteQL.
- Reports: computed. Ledger lines from SuiteQL over transaction accounting lines.
- Limits: concurrency 2 per account by default (license dependent; `limits` can replace it).
- Unsettled: transaction status codes and their mapping; filtering on `lastModifiedDate`; SuiteQL table and column
  names for ledger lines; refresh behavior for confidential clients; idempotency support for writes.

## 7. Candidates after version 1

Each candidate gets research notes in `vendors/` and a section here before its connector is planned. Sources found so
far, to be confirmed in that research:

- Sage Accounting: researched, see section 7.5.
- Microsoft Dynamics 365 Business Central: researched, see section 7.1.
- MYOB Business: researched, see section 7.2.
- FreeAgent: researched, see section 7.3.
- Exact Online: researched, see section 7.4.

### 7.1 Microsoft Dynamics 365 Business Central (`business-central`)

- Notes: `vendors/business-central.md`.
- First adapter: `v2.0`, the standard API (`/api/v2.0`). Microsoft updates it monthly without a new version number.
- API: OData v4 over REST, JSON. Host `https://api.businesscentral.dynamics.com/v2.0/{tenant}/{environment}/api/v2.0`.
  Every object call names a company: `companies({companyId})/...`.
- Auth: OAuth 2.0 through Microsoft Entra ID, scope `https://api.businesscentral.dynamics.com/.default`. Authorization
  code first: one sign-in reaches every environment and company the user can open, so several companies per sign-in.
  The Entra tenant id, the environment name and the company id are tenant attributes. Client credentials
  (service-to-service) comes later; it also needs the app to be enabled inside Business Central by an admin.
- Contacts: customers and vendors are separate objects: `contactRoles: separate`.
- Objects: company information, accounting periods (read), accounts (read only: the API has no create or update),
  customers, vendors, items, tax groups and tax areas, sales invoices, sales credit memos, purchase invoices,
  purchase credit memos, customer payments and vendor payments (lines of payment journals, applied to one invoice
  each), journals and journal lines, general ledger entries (read), bank accounts, currencies, exchange rates (read),
  dimensions (read, the tracking concept), document attachments. A document is created as a draft and posted with
  its `post` action.
- Sync: `$filter` on `lastModifiedDateTime` (`best_effort`, until a sandbox shows it is complete). Polling has no
  deleted-record feed; deletes are known only from webhook notifications.
- Reports: native trial balance, balance sheet, income statement, cash flow statement, aged receivables and aged
  payables. General ledger from general ledger entries.
- Limits: 5 concurrent requests and 6000 requests per 5-minute sliding window, per user; page size at most 20,000.
  Clients must handle 429, 503 and 504.
- Sandbox access, for the owner: a sandbox needs a Business Central tenant. The docs name a 30-day trial tenant
  (cost, limits and lead time not stated) and a Partner Sandbox license (needs a Microsoft partner id and at least
  five users, paid monthly, price not stated, does not expire). Every paid subscription also includes three sandbox
  environments. Lead time is not stated; the docs advise waiting 24 hours after a trial sign-up before load tests.
- Unsettled: access token lifetime; default page size and the next-link field; how a report takes its date filter;
  account sub-category values; payment application to credit memos and partial application; the HTTP status of a
  stale `If-Match`; the error body shape; whether bank transactions are reachable through the standard API.

- What the standard API cannot do (read in its source, https://github.com/microsoft/BCApps, 2026-12-27): payments and
  journal lines are lines of an unposted journal, and no endpoint shows them once they are posted; `post` posts every
  line of the journal, so each write needs a journal of its own; purchase invoices and credit memos have no remaining
  amount; tax groups have no percentage.
- What fills the gap: two read-only APIs in the same source that the manual does not describe,
  `microsoft/reportsFinance/beta` (customer, vendor and general ledger entries) and `microsoft/analytics/v1.0` (customer
  and vendor ledger entries with what each payment settled and what is open). A trial tenant must show that both are there
  and what the date filter of the second does. Without them the `balance` of a bill cannot be filled, so nothing is built
  before that (#277).

### 7.2 MYOB Business (`myob`)

- Not started: its terms need the owner's decision (#278). The terms of the developer program
  (https://developer.myob.com/program/terms-conditions/business-api-tandcs/, read 2026-12-27) forbid using the platform
  "for the purpose of attempting to move customers off MYOB", an "API-brokering layer" for applications outside the
  member's own, and sublicensing. Whether a library that each host runs with its own key falls under these is not stated.

- Notes: `vendors/myob.md`.
- First adapter: `v2`, chosen by the `x-myobapi-version` header. Cloud host `https://api.myob.com/accountright`; the
  desktop and network hosts of AccountRight are out of scope.
- Markets: Australia and New Zealand. Each company file has a two-letter country.
- Auth: OAuth 2.0 authorization code at `secure.myob.com`, with granular scopes (`sme-general-ledger`, `sme-sales`,
  `sme-purchases`, `sme-banking`, `sme-contacts-customer`, `sme-contacts-supplier` and others). The redirect returns a
  `businessId` that names the company file in every path: one company per sign-in. Every call also sends the app's
  `x-myobapi-key`. Whether the company file credentials header (`x-myobapi-cftoken`) is still needed for MYOB Business
  files is unsettled.
- Contacts: customers and suppliers are separate objects: `contactRoles: separate`.
- Objects: accounts, customers, suppliers, items, tax codes (read only for MYOB Business files), sales invoices (credit
  notes are invoices with status `Credit`), credit settlements and refunds, bills (debits are bills with status
  `Debit`), debit settlements and refunds, customer payments, supplier payments, general journals, spend money and
  receive money, bank feed statement lines (read), currencies (read, one current rate each, no history), jobs and
  categories (the tracking concepts), attachments on spend money and item bills. The combined `/Sale/Invoice` and
  `/Purchase/Bill` endpoints only read; writes go through the per-layout endpoints, which are unsettled.
- Sync: `$filter` on `LastModified` where the object has it (`best_effort`). No deleted-record feed for objects; the
  journal transaction history report marks deleted journals (`OperationType` `Deleted`).
- Reports: native balance sheet and profit and loss (cash or accrual basis). Trial balance from the account register
  (monthly activity per account). Aged receivables and payables are computed from open invoices and bills. General
  ledger from the journal transaction history.
- Limits: a daily and a per-second limit per API key, answered with HTTP 403 and `RateLimitError`, not 429. The numbers
  are shown only after an app is registered. Start with 5 per second and 4 concurrent, marked as a guess in a comment
  beside the value. Page size at most 1000 (5000 for contacts and the account register).
- Sandbox access, for the owner: needs a paid developer program membership: Developer Access is $110 a month (GST
  included; currency not stated, the program is Australian) and includes a shared sandbox company file. MYOB sends the
  sandbox invitation after the API access request; lead time is not stated.
- Unsettled: rate limit numbers; access and refresh token lifetimes (the docs show 1200 seconds as an example); the
  per-layout invoice and bill endpoints for writes; the `LastModified` filter on each object; account type values;
  base currency (not on any settings page read); the 2026 scope changes and re-consent dates; attachment size limits.

### 7.3 FreeAgent (`freeagent`)

- Not started: its terms need the owner's decision (#279). Clause 3.8.6 of https://dev.freeagent.com/docs/api_terms (read
  2026-12-27) forbids "functionality allowing the migration of data from FreeAgent to a competing service". Whether it
  covers a library is not stated.
- Notes: `vendors/freeagent.md`.
- First adapter: `v2`, the path version, with the `X-Api-Version` date header pinned to the date the adapter was
  written. A new header date that breaks the mapping is a new adapter.
- Markets: UK, US and a "universal" company type. Each company has one base currency.
- Auth: OAuth 2.0 authorization code at `api.freeagent.com/v2/approve_app`, token at `/v2/token_endpoint` with HTTP
  Basic client credentials. Access token one hour; each refresh returns a new refresh token. There are no scopes: the
  signed-in user's access level (0 to 8) decides what the app can do. Reports and journals need level 7, so the
  connector needs a user with tax and accounting access for full use.
- Tenancy: one token reaches the signed-in user's company only. The Accountancy Practice API (one practice token,
  each client chosen by the `X-Subdomain` header) is a separate app type and out of scope for the first adapter.
- Ids: every object's id is its URL; references between objects are URLs. Categories (the chart of accounts) are
  addressed by nominal code.
- Contacts: one object; customer or supplier is not a field, only a list filter. `contactRoles: combined`, with the
  role derived from use.
- Objects: categories (accounts), contacts, price list items, invoices (status changes only through transition
  endpoints), credit notes, bills, journal sets (credits are negative debit values), bank accounts, bank transactions,
  bank transaction explanations, projects and tracking groups (read only), attachments. Invoice receipts and bill
  payments are bank transaction explanations that point at the invoice or bill (`paid_invoice`, `paid_bill`); there
  is no payment object. Sales tax rates live on the company, not in a list.
- Sync: `updated_since` on contacts, invoices, credit notes, bills, explanations, bank transactions and journal sets
  (`best_effort`). Categories, price list items and projects have no filter and are read whole. No deleted-record
  feed and no webhooks.
- Reports: native trial balance, balance sheet (as at a date, values rounded to whole units) and profit and loss.
  General ledger from the accounting transactions endpoint. Aged receivables and payables are computed from open
  invoices and bills.
- Limits: 120 requests a minute and 3600 an hour per user, 15 token refreshes a minute; HTTP 429 with `Retry-After`.
  Page size at most 100.
- Sandbox access, for the owner: free. Sign up for a temporary company at the sandbox host, finish the company setup
  stages, and register an app in the developer dashboard. No lead time is stated. API use is free under the API terms.
- Unsettled: the error body shape and status list; the refresh token lifetime (the docs show only a sample value);
  whether balance sheet rounding loses precision the unified report needs; the full sales tax registration status
  values; whether the `X-Api-Version` header must be sent from the start.

### 7.4 Exact Online (`exact-online`)

- Notes: `vendors/exact-online.md`. The resource pages at `start.exactonline.nl/docs` were read directly, and the articles
  of the support knowledge base on auth, limits, errors, paging and webhooks in a browser on 2026-12-27.
- Not started: no documented call matches a payment with an invoice (#280). A payment is a line of a bank or cash entry,
  and the REST API only shows the open items and whether one is fully paid. A test administration has to show how a
  payment names what it settles, and how one is matched, before the connector can read or write allocations.
- Auth: OAuth 2.0 authorization code, at `/api/oauth2/auth` and `/api/oauth2/token` of the country's host. An access token
  lasts 600 seconds and cannot be refreshed before 570. A refresh token lasts 30 days, works once, and each refresh gives a
  new one. The redirect address must be a public `https` address.
- First adapter: `v1`, the `/api/v1/` path.
- Tenancy: every object path names a division (`/api/v1/{division}/...`). One sign-in can reach several divisions;
  the current one comes from `/api/v1/current/Me`. The connector treats the division as a tenant attribute, one company
  per handle. The country host is also a tenant attribute.
- Contacts: CRM accounts carry customer and supplier flags on one record: `contactRoles: combined`.
- Objects: GL accounts and classifications, CRM accounts, items, VAT codes, sales invoices (the order-style invoice)
  and sales entries (the posted ledger entry), purchase entries (bills), general journal entries, bank and cash
  entries, receivables and payables (open items), exchange rates, documents with attachments, projects, cost centers
  and cost units.
- Sync: the Sync endpoints return rows changed after a `Timestamp`, 1000 rows a page, and `SyncDeleted` lists
  deleted rows. Sync is `reliable` for objects that have a Sync endpoint and `best_effort` for the rest. A division
  move resets timestamps and needs a full resync.
- Reports: native profit and loss overview, balance by classification, aged receivables and payables lists. Trial
  balance from `FinancialReportingBalance`. General ledger from transaction lines.
- Limits: 60 calls a minute and 5,000 a day, per app and company, and no calls at the same time: `concurrent` is 1. More
  than 10 answers of 400, 401, 403 or 404 in an hour from one endpoint block the app for that company for an hour. Page
  size 60 on ordinary endpoints, 1000 on Bulk and Sync. Some endpoints refuse a read without a filter.
- Sandbox access, for the owner: a developer subscription of 15 euro a month includes test administrations
  (https://www.exact.com/nl/app-store/developer, read 2026-12-27).
- Terms: the App Center terms of October 2018 have no clause found against competing products or moving data. Whether they
  are the current ones is not confirmed.
- Unsettled: how a payment is matched with an invoice; the shape of the error body; the date format; the host of each
  country; the attachment size limit. A sandbox call settles these.

### 7.5 Sage Accounting (`sage-accounting`)

- Built, in https://github.com/BlueRival/billfold-sage-accounting-connector. Its `.agents/decisions.md` holds what is decided since,
  and what a trial business has to settle.
- Notes: `vendors/sage-accounting.md`. A different product from Sage Intacct (section 3).
- First adapter: `v3.1`, the path version. Host `https://api.accounting.sage.com/v3.1`.
- Markets: Canada, United Kingdom and Ireland. Not the US.
- Auth: OAuth 2.0 authorization code. Access token five minutes; the refresh token lives 31 days and rotates on every
  refresh (`every_refresh`). Scope `full_access`, or `readonly`.
- Tenancy: one sign-in reaches every business of the user. The business id is a tenant attribute and is sent in the
  `X-Business` header on every call; without it the vendor picks a business.
- Contacts: a contact is a customer or a vendor, since only one type can be assigned: `contactRoles: separate`.
- Objects: ledger accounts, contacts, sales invoices, sales credit notes, purchase invoices, purchase credit notes,
  contact payments and refunds, allocations, journals (create and delete, no update), tax rates, financial settings.
  A line's tax amount is computed by the caller, so the connector computes it from the tax rate.
- Writes: a change of a document sends the whole document again. Records are made in the home currency only, until a trial
  business shows which way around the exchange rate is.
- Sync: `updated_or_created_since` on every list. `deleted_since` covers contacts, documents, payments and journals, not
  accounts and tax rates. `best_effort` until a trial business shows it is complete.
- Reports: native trial balance. General ledger from ledger entries. Core computes the others.
- Limits: 1,296,000 requests a day and 150 at the same time, per app. Page size at most 200. A page past the end repeats
  the last page: the loop ends on `$next`.
- Create with a key: `idempotency_id`, honored for 7 days (#183).
- Sandbox access, for the owner: there is no sandbox. A 30-day trial business (United Kingdom only), extended by 12
  months through a form, and an app in the developer site. The cost is not stated.
- Unsettled: account type values and their mapping to classes; the headers of a 429; whether the base currency can
  change; how a deleted ledger entry shows in a sync; whether purchase documents can be drafts; the sign of credit note
  amounts; exchange rate direction (`exchange_rate` and `inverse_exchange_rate`).
