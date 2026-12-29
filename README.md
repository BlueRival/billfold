# Billfold

<img src="https://bluerival.com/oss/billfold/_assets/_mascot/icon_center_300.png" alt="The Billfold emperor penguin" width="180" align="right">

[![Release](https://github.com/BlueRival/billfold/actions/workflows/release.yml/badge.svg)](https://github.com/BlueRival/billfold/actions/workflows/release.yml)
[![codecov](https://codecov.io/gh/BlueRival/billfold/branch/main/graph/badge.svg)](https://codecov.io/gh/BlueRival/billfold)
[![Quality Gate Status](https://sonarqube.us/api/project_badges/measure?project=BlueRival_billfold2&metric=alert_status)](https://sonarqube.us/summary/new_code?id=BlueRival_billfold2)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/BlueRival/billfold/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/billfold)
[![Socket Badge](https://badge.socket.dev/npm/package/@billfold/server)](https://badge.socket.dev/npm/package/@billfold/server)

**One TypeScript interface for many online accounting systems.**

[Documentation and examples](https://bluerival.com/oss/billfold) | [Change log](https://github.com/BlueRival/billfold/blob/main/CHANGELOG.md)

**Status: first release.** It connects to QuickBooks Online, Xero and FreshBooks. Before 1.0.0 a new minor version, such as
0.2.0, may change how you use it. A new revision, such as 0.1.1, does not.

An application links its customers' accounting companies, each through the system that customer uses, then reads
and writes accounts, contacts, invoices, bills, payments, journals and financial reports through one set of types.

- **One interface:** the code that works with a company is the same for every accounting system.
- **Says what each system can do:** what a system does not support comes back as a typed "not supported" result,
  never a silent gap.
- **Outcomes are values:** not found, rejected and rate limited are typed results. A throw means a bug.
- **Keeps nothing:** no storage. Your application holds each sign-in, and Billfold tells it when to save a new one.
- **The plumbing once:** retries, rate limits, token refresh and paging live in Billfold, the same for every system.

<br clear="right">

## Install

Install the core, and the connector of each accounting system that you want to reach:

```sh
npm install @billfold/server @billfold/xero
```

Node.js 22.18.0 or newer. Works with `import` and with `require`.

## Connectors

| Accounting system | Package                                                                                        | State                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| QuickBooks Online | [`@billfold/quickbooks`](https://github.com/BlueRival/billfold-quickbooks-connector)           | On npm                                                         |
| Xero              | [`@billfold/xero`](https://github.com/BlueRival/billfold-xero-connector)                       | On npm                                                         |
| FreshBooks        | [`@billfold/freshbooks`](https://github.com/BlueRival/billfold-freshbooks-connector)           | On npm                                                         |
| Sage Intacct      | [`@billfold/sage-intacct`](https://github.com/BlueRival/billfold-sage-intacct-connector)       | Written, not released: its documentation leaves questions open |
| Sage Accounting   | [`@billfold/sage-accounting`](https://github.com/BlueRival/billfold-sage-accounting-connector) | Written, not released: its documentation leaves questions open |
| Zoho Books        | [`@billfold/zoho-books`](https://github.com/BlueRival/billfold-zoho-books-connector)           | Written, not released: its documentation leaves questions open |

More are planned. Billfold is not affiliated with or endorsed by any of these vendors. The README of each connector says
how to register an app with the vendor, and what the connector cannot do.

## Quick start

Send a user to their accounting system to link a company. Save what comes back, and use it to open a handle to the books:

```typescript
import { connect, finishSignIn, startSignIn } from '@billfold/server';
import { xero } from '@billfold/xero';

const app = {
  connector: xero,
  options: { clientId: 'your client ID', clientSecret: 'your client secret' },
  redirectUri: 'https://app.test/callback',
};

// 1. In the route that starts the sign-in.
const started = await startSignIn({
  ...app,
  access: 'read_write',
  state: 'a value that ties the answer to this user',
});
if (!started.ok) throw new Error(started.error.message);
// Keep started.value.session on your server, and send the user to started.value.url.

// 2. In the route that they come back to.
const finished = await finishSignIn({
  ...app,
  session: started.value.session,
  callbackParams: { code: 'from the address', state: 'from the address' },
});
if (!finished.ok) throw new Error(finished.error.message);
let { credentials } = finished.value; // Save this text, encrypted.

// 3. Whenever you need the books.
const books = await connect({
  ...app,
  credentials,
  companyId: finished.value.companies[0].companyId,
  // Billfold calls this when the sign-in is renewed. In your database, do it under a lock.
  updateCredentials: async refresh => {
    credentials = await refresh(credentials);
    return credentials;
  },
});
if (!books.ok) throw new Error(books.error.message);

const invoices = await books.value.invoices.list({ pageSize: 50 });
if (invoices.ok) {
  for (const { number, balance, currency } of invoices.value.items) {
    console.log(number, balance, currency);
  }
}
```

In plain JavaScript the same code works, with `import` or with `require`:

```javascript
const { connect } = require('@billfold/server');
const { xero } = require('@billfold/xero');
```

Amounts are whole numbers of the currency's smallest unit, so totals never drift by a cent:

```typescript
import { fromMinorUnits, toMinorUnits } from '@billfold/server';

toMinorUnits('19.99', 'USD'); // { ok: true, value: 1999 }
fromMinorUnits(1999, 'USD'); // { ok: true, value: '19.99' }
toMinorUnits('19.99', 'JPY').ok; // false: yen have no cents
```

Files such as a receipt are attached to a record, as base64 text:

```typescript
import { readFile } from 'node:fs/promises';

const bytes = await readFile('receipt.pdf');
const added = await books.value.bills.attachments.add(billId, {
  name: 'receipt.pdf',
  contentType: 'application/pdf',
  content: bytes.toString('base64'),
});
```

`attachments` in the capabilities of each type says what a connection can do with files, and how large one can be.

## What each connector can do

What the released connectors do with each type of record, and the basis of each report. "no" means not offered yet.
`capabilities` gives the same for a connected company, down to each field.

<!-- capabilities: written by npm run docs:capabilities -->

|                                | QuickBooks Online            | Xero                               | FreshBooks                   |
| ------------------------------ | ---------------------------- | ---------------------------------- | ---------------------------- |
| Accounts                       | read, create, update         | read, create, update               | read                         |
| Contacts                       | read, create, update         | read, create, update               | read, create, update         |
| Items                          | read, create, update         | read, create, update               | read, create, update         |
| Tax rates                      | read, create                 | read, create, update               | read, create, update, delete |
| Tracking categories            | read                         | read, create, update               | no                           |
| Tracking options               | read, create, update         | read, create, update               | no                           |
| Invoices                       | read, create, update, delete | read, create, update, void, delete | read, create, update, delete |
| Credit notes                   | read, create, update, delete | read, create, update, void, delete | read, create, update, delete |
| Payments                       | read, create, delete         | read, create, void                 | read, create, delete         |
| Refunds                        | read, create, delete         | read, create, void                 | not in this system           |
| Bills                          | read, create, update, delete | read, create, update, void, delete | read, create, update, delete |
| Vendor credits                 | read, create, update, delete | read, create, update, void, delete | not in this system           |
| Bill payments                  | read, create, delete         | read, create, void                 | read, create, delete         |
| Vendor refunds                 | read, create, delete         | read, create, void                 | not in this system           |
| Estimates                      | read, create, update, delete | read, create, update, delete       | no                           |
| Purchase orders                | read, create, update, delete | read, create, update, delete       | no                           |
| Bank transactions              | read, create, update, delete | read, create, update, delete       | read, create, update, delete |
| Transfers between own accounts | read, create, update, delete | read, create, delete               | no                           |
| Journal entries                | read, create, update, delete | read, create, update, void, delete | read, create, update         |
| Ledger lines                   | read                         | no                                 | read                         |
| Files attached to records      | list, download, add, remove  | list, download, add                | no                           |
| Trial balance                  | accrual, cash                | accrual, cash                      | accrual, cash                |
| Profit and loss                | accrual, cash                | accrual, cash                      | accrual, cash                |
| Balance sheet                  | accrual, cash                | accrual, cash                      | accrual, cash                |
| General ledger                 | accrual                      | no                                 | accrual                      |
| Aged receivables               | accrual                      | accrual                            | accrual                      |
| Aged payables                  | accrual                      | accrual                            | accrual                      |

<!-- end of capabilities -->

## Keep a copy in sync

To keep a copy of the records, list what changed since your last sync, and save each record by its id:

- Note the time before a sync starts. Start the next one with `modifiedSince` 5 minutes before that time. An accounting
  system's list can be behind for a moment after a write, and the overlap catches what it missed.
- Deleted records come from `listDeleted`, where the accounting system has them.
- `capabilities` says for each type of record whether `modifiedSince` works. Where it does not, list all of them.

## Exports

| Export                                                                                        | What it does                                                                                |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `startSignIn`                                                                                 | Gives the address to send a user to, to link their company.                                 |
| `finishSignIn`                                                                                | Turns what the user came back with into credentials to save, and their companies.           |
| `signInAsApp`                                                                                 | Signs the app in with its own keys, where the accounting system allows it.                  |
| `refreshSignIn`                                                                               | Refreshes a saved sign-in without opening a company, so that one nobody uses stays alive.   |
| `signInEndsAt`                                                                                | Says when a saved sign-in ends if nobody uses it, where the accounting system names an end. |
| `revokeSignIn`                                                                                | Ends a sign-in at the accounting system.                                                    |
| `readWebhook`                                                                                 | Reads a webhook of the accounting system: what changed, and what to answer.                 |
| `connect`                                                                                     | Opens a handle to the books of one company.                                                 |
| `connection.webhooks`                                                                         | Turns the webhooks of a company on and off, where the system has an API for it.             |
| `connection.invoices.attachments`                                                             | Lists, downloads, adds and removes the files of a record. Most other types have it too.     |
| `createLimiter`                                                                               | Makes a limiter that handles of one account or one app share.                               |
| `toMinorUnits`, `fromMinorUnits`                                                              | Turn a decimal amount into a whole number of minor units, and back.                         |
| `LocalDate`, `Invoice`, `Contact` and the rest                                                | zod schemas of the unified model. Each type is `z.infer` of its schema.                     |
| `@billfold/server/connector`                                                                  | What a connector package is written against.                                                |
| [`@billfold/server/testkit`](https://github.com/BlueRival/billfold/blob/main/docs/testkit.md) | Tests a connector on mocked answers, without a network.                                     |

## Links

- Home page: https://bluerival.com/oss/billfold
- Source: https://github.com/BlueRival/billfold
- Issues: https://github.com/BlueRival/billfold/issues

## License

Apache License 2.0. If you need a different license, write to oss@bluerival.com and we will discuss the details.

See [LICENSE](https://github.com/BlueRival/billfold/blob/main/LICENSE) and [NOTICE](https://github.com/BlueRival/billfold/blob/main/NOTICE). Versions up to 0.0.92 keep the MIT
license they were released under.
