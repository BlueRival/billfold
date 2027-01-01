# Change log

## 0.1.7 - 2027-01-01

- SECURITY.md says that version 0 is strictly for non-production use, and that all our software is used at your own risk and has no warranty.
- SECURITY.md no longer promises a time for an answer or a fix for version 0.

## 0.1.6 - 2026-12-29

- The README shows which connectors have estimates, purchase orders, bank transactions, transfers and files.

## 0.1.5 - 2026-12-29

- Added: `transfers` on a connection, and the ledger source `transfer`. No connector offers them yet, and `capabilities()` says so.

## 0.1.4 - 2026-12-28

- Files can be attached to records: `attachments` on every type lists, downloads, adds and removes them, where the connector has it.
- The testkit checks the attachments of a connector.

## 0.1.3 - 2026-12-28

- Added: `bankTransactions` on a connection. No connector offers them yet, and `capabilities()` says so.

## 0.1.2 - 2026-12-28

- Added: `estimates` and `purchaseOrders` on a connection. No connector offers them yet, and `capabilities()` says so.

## 0.1.1 - 2026-12-28

- `refreshSignIn` refreshes a saved sign-in without opening a company, and `signInEndsAt` says when one ends if nobody uses it.
- `updateCredentials` may return `undefined` when the saved sign-in is gone. The call then gives `auth_required`.

## 0.1.0 - 2026-12-28

- First release for use, with connectors for QuickBooks Online, Xero and FreshBooks. The code is the same as in 0.0.94. To upgrade, install 0.1.0 of `@billfold/server` and of your connectors together: a connector older than 0.1.0 does not accept this version.

## 0.0.94 - 2026-12-28

- First release for use, with connectors for QuickBooks Online, Xero and FreshBooks. Before 1.0.0 a new minor version may change how you use it, and a new revision does not.

## 0.0.93 - 2026-12-28

- The license is now the Apache License 2.0, which includes a patent grant. It was MIT. Versions up to 0.0.92 keep the MIT license.

## 0.0.92 - 2026-12-27

- Internal: Codecov checks the coverage floor of 90 percent.

## 0.0.91 - 2026-12-27

- Internal: the README and the page of the testkit are up to date.

## 0.0.90 - 2026-12-27

- Fixed: aged reports were refused while a record in another currency was open, in a system whose books hold the home currency only.

## 0.0.89 - 2026-12-27

- The trial balance, the profit and loss and the balance sheet can be computed on the cash basis where the accounting system does not make them. `capabilities().reports` says where.

## 0.0.88 - 2026-12-27

- The aged reports can be made for a past day where core computes them and the accounting system's records allow it. `capabilities().reports` says so with `anyDay`.
- An allocation of a payment has the day it was used, when that differs from the day of the payment.

## 0.0.87 - 2026-12-27

- The README shows which connectors read and write refunds and tax rates.

## 0.0.86 - 2026-12-27

- Added: create and change tax rates, where the accounting system allows it.

## 0.0.85 - 2026-12-27

- Added: `connection.webhooks` turns webhooks on and off, where the accounting system has an API for it.
- Added: `readWebhook` takes several secrets, and gives `confirm` for a request that asks whether an address is yours.

## 0.0.84 - 2026-12-27

- Fixed: a void refund with the amount 0 can be read.

## 0.0.83 - 2026-12-27

- Added: `refunds` and `vendorRefunds` on a connection, for money that is paid back. No connector offers them yet, and `capabilities()` says when one does.
- A ledger line can come from a `refund` or a `vendor_refund`.

## 0.0.82 - 2026-12-27

- Internal: the capability table shows what the connectors can do with tracking categories and options.

## 0.0.81 - 2026-12-27

- Removed: `signInLive`, `openLive` and `recordingFetch` from `@billfold/server/testkit`. No test calls an accounting system.

## 0.0.80 - 2026-12-27

- A refused change can have the reason `record_unused`, for systems that archive a record only once it has been used.

## 0.0.79 - 2026-12-27

- The client suite of the testkit no longer reports a list by time when only the answer to a create leaves the time out.

## 0.0.78 - 2026-12-27

- Tracking categories and tracking options can be created, changed and archived, where the connector supports it.

## 0.0.77 - 2026-12-27

- Internal: a library is approved once for core and all connectors.

## 0.0.76 - 2026-12-27

- Internal: coverage has a floor of 90 percent, and the number of tests is no longer a metric.

## 0.0.75 - 2026-12-27

- Internal: the repository no longer holds copies of the connectors.

## 0.0.74 - 2026-12-27

- The website says which connectors can be tried now.

## 0.0.73 - 2026-12-27

- The README shows how to link a company and read its invoices, and what each connector can do.

## 0.0.72 - 2026-12-27

- Internal: newer release workflow.

## 0.0.71 - 2026-12-27

- Internal: notes on four candidate systems.

## 0.0.70 - 2026-12-27

- The README says that a connector for Zoho Books is written, and is not released yet.

## 0.0.69 - 2026-12-27

- Fixed: a recorded live run no longer fails now and then with "Body is unusable" on Node.js up to 22.18.

## 0.0.68 - 2026-12-27

- Added: `credentialAttributes` of `runConnectorContract`, for a connector that keeps attributes with its credentials.

## 0.0.67 - 2026-12-27

- A connector can name the word in front of the access token, for a system that does not take `Bearer`.

## 0.0.66 - 2026-12-27

- The README says that a connector for Sage Accounting is written, and is not released yet.

## 0.0.65 - 2026-12-27

- The README says which connectors are on npm.

## 0.0.64 - 2026-12-27

- Fixed: a connector fixture can have an answer of status 204.

## 0.0.63 - 2026-12-27

- Added: `signInLive`, `openLive` and `recordingFetch` in `@billfold/server/testkit`, for tests against a real test company.

## 0.0.62 - 2026-12-27

- Added: a guide to `@billfold/server/testkit`, for people who write a connector.

## 0.0.61 - 2026-12-27

- Internal: the website shows the FreshBooks connector.

## 0.0.60 - 2026-12-26

- Added: `ledgerCurrencies` in the capabilities says when the ledger and the reports leave out records in other currencies.

## 0.0.59 - 2026-12-26

- Added: `absent` in the capabilities names the types of records that the accounting system does not have.
- Added: aged reports for systems without credit notes or vendor credits.

## 0.0.58 - 2026-12-26

- Added: a connector can check a webhook signature that covers a text made from the body.

## 0.0.57 - 2026-12-26

- Fixed: the client suite reported a connection whose deleted records have no time.

## 0.0.56 - 2026-12-26

- Fixed: the client suite gave up on bills when the first account it tried was one that the system keeps for itself.

## 0.0.55 - 2026-12-26

- Fixed: the client suite looked for a deleted record on the first page only.

## 0.0.54 - 2026-12-26

- The client suite names an account on every line of a document where no line can name an item.

## 0.0.53 - 2026-12-26

- The client suite writes each account with a tax rate that fits its type.

## 0.0.52 - 2026-12-26

- Fixed: a request ends at its time limit, and when the host aborts, also when the `fetch` that the host supplies does not stop.

## 0.0.51 - 2026-12-26

- Fixed: the client suite of the testkit no longer pays a document that the accounting system settled in the meantime.

## 0.0.50 - 2026-12-26

- Fixed: the client suite no longer reports `item.update.id` for a connector that cannot write every type of item.

## 0.0.49 - 2026-12-26

- The description of `unitPrice` says that it includes tax exactly when the amount of its line does.

## 0.0.48 - 2026-12-25

- The contract suite of the test kit can be given the attributes of its test company, for connectors that need one.

## 0.0.47 - 2026-12-25

- The pages on the website say plainly what is built and what is not.

## 0.0.46 - 2026-12-25

- The README shows the test coverage and the quality gate.

## 0.0.45 - 2026-12-25

- Internal: the first findings of SonarQube Cloud are settled.

## 0.0.44 - 2026-12-25

- Internal: the recorded package size and test time are real.

## 0.0.43 - 2026-12-25

- Internal: the website can import the project's pages again.

## 0.0.42 - 2026-12-25

- The website has an example of a limiter that several processes share.

## 0.0.41 - 2026-12-25

- The README says how to keep a copy of the records in sync.

## 0.0.40 - 2026-12-25

- `readWebhook` reads a webhook of the accounting system: what changed, and what to answer. `ObjectCapabilities.webhooks` says for which types of records a system sends them.

## 0.0.39 - 2026-12-25

- The client suite of `@billfold/server/testkit` finds a connector that refuses a payment or a used credit when it is sent again with its key.

## 0.0.38 - 2026-12-25

- `signInAsApp` signs an app in with its own keys, with no user in a browser, for accounting systems that allow it. `connector.manifest.appSignIn` says which ones do.

## 0.0.37 - 2026-12-25

- `create` takes a `key`, so a create whose answer was lost can be sent again without making a second record. `createKeySeconds` in `capabilities()` says for how long, and is absent where the connector does not support it.

## 0.0.36 - 2026-12-24

- Internal: the website folder lists the connector packages.

## 0.0.35 - 2026-12-24

- Internal: the documents say who may approve a pull request.

## 0.0.34 - 2026-12-24

- Internal: Bump oxlint from 1.98.0 to 1.99.0 in the npm group across 1 directory

## 0.0.33 - 2026-12-24

- Internal: Bump the actions group across 1 directory with 2 updates

## 0.0.32 - 2026-12-24

- Internal: only a pull request from the public needs an approval.

## 0.0.31 - 2026-12-24

- Internal: a design for optional auth, transport and storage packages.

## 0.0.30 - 2026-12-24

- Internal: `CODEOWNERS` names the maintainers team.

## 0.0.29 - 2026-12-24

- The connector test suite writes documents with a tax rate above 0 percent where the company has one.

## 0.0.28 - 2026-12-24

- Internal: the release code that the shared workflow replaces is removed.

## 0.0.27 - 2026-12-24

- Internal: the recorded Scorecard score is that of the new repository.

## 0.0.26 - 2026-12-24

- Internal: releases are made by the shared workflow of BlueRival's open-source projects.

## 0.0.25 - 2026-12-24

- The client suite no longer writes a line for an item without an account, where another item has one.

## 0.0.24 - 2026-12-24

- QuickBooks: a tax inclusive document without inclusive line amounts no longer stops the list it is in.

## 0.0.23 - 2026-12-24

- QuickBooks: tax codes with a tax charged on another tax are listed, with their exact rate.

## 0.0.22 - 2026-12-24

- Internal: SonarQube Cloud analyzes the code.

## 0.0.21 - 2026-12-24

- Internal: the badge row shows only results from a test, a scanner or an outside service.

## 0.0.20 - 2026-12-24

- Internal: the metrics no longer depend on bestpractices.dev.

## 0.0.19 - 2026-12-24

- Journal lines have `taxAmount`, and journal entries with tax balance.
- Xero: a journal entry made with tax included shows amounts without tax.

## 0.0.18 - 2026-12-24

- Internal: research notes for Sage Accounting.

## 0.0.17 - 2026-12-24

- QuickBooks: the currency of a new customer or vendor can be set.

## 0.0.16 - 2026-12-24

- QuickBooks: outside the US, every tax rate that a record names can be read, and the UK reverse charge rates are listed.

## 0.0.15 - 2026-12-24

- Internal: a slow machine no longer fails a test.

## 0.0.14 - 2026-12-24

- QuickBooks: the balance sheet works for UK companies.

## 0.0.13 - 2026-12-24

- QuickBooks: ledger lines of UK and Canadian companies have the right source type.

## 0.0.12 - 2026-12-24

- QuickBooks: ledger lines and the general ledger show the right home currency amounts for transactions in a foreign currency, and include exchange gains and losses.

## 0.0.11 - 2026-12-24

- Xero: the profit and loss and the trial balance work for organisations outside the US that have currency gains.

## 0.0.10 - 2026-12-24

- Core is now the npm package `@billfold/server`. Install it and import from it. The package `billfold` still works: it gives you everything from `@billfold/server`.

## 0.0.9 - 2026-12-24

- Internal: built and checked with TypeScript 7.1.2. change_scope: revision Closes #180

## 0.0.8 - 2026-12-24

- Internal: a failed publish shows npm's reason.

## 0.0.7 - 2026-12-24

- Internal: the live tests record the times of their requests and answers.

## 0.0.6 - 2026-12-24

- Internal: Bump fast-check from 4.11.0 to 5.0.1

## 0.0.5 - 2026-12-24

- Internal: a test checks the website folder before a release.

## 0.0.4 - 2026-12-24

- Internal: Dependabot updates the packages of the release scripts too.

## 0.0.3 - 2026-12-24

- `toMinorUnits` no longer takes seconds for text with a very long fraction.

## 0.0.2 - 2026-12-24

- Added: the unified model, the core runtime, the testkit (`billfold/testkit`) and the computed reports, built since 0.0.1.
- Changed, for connector authors: `ConnectorAuth` has a required `classify`, and the adapter's classifier reads a call's responses unless a request brings its own.
- Changed, for connector authors: `CallContext` no longer has `access`.
