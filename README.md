# Billfold

<img src="https://bluerival.com/oss/billfold/_assets/_mascot/icon_center_300.png" alt="The Billfold emperor penguin" width="180" align="right">

[![Release](https://github.com/BlueRival/billfold/actions/workflows/release.yml/badge.svg)](https://github.com/BlueRival/billfold/actions/workflows/release.yml)
[![codecov](https://codecov.io/gh/BlueRival/billfold/branch/main/graph/badge.svg)](https://codecov.io/gh/BlueRival/billfold)
[![Quality Gate Status](https://sonarqube.us/api/project_badges/measure?project=BlueRival_billfold2&metric=alert_status)](https://sonarqube.us/summary/new_code?id=BlueRival_billfold2)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/BlueRival/billfold/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/billfold)
[![Socket Badge](https://badge.socket.dev/npm/package/@billfold/server)](https://badge.socket.dev/npm/package/@billfold/server)

**One TypeScript interface for many online accounting systems.**

[Documentation and examples](https://bluerival.com/oss/billfold) | [Change log](https://github.com/BlueRival/billfold/blob/main/CHANGELOG.md)

**Status: test release.** This version does not connect to any accounting system yet, and anything in it may change
before 1.0.0. Do not build on it yet.

An application links its customers' accounting companies, each through the system that customer uses, then reads
and writes accounts, contacts, invoices, bills, payments, journals and financial reports through one set of types.

- **One interface:** the code that works with a company is the same for every accounting system.
- **Says what each system can do:** what a system does not support comes back as a typed "not supported" result,
  never a silent gap.
- **Outcomes are values:** not found, rejected and rate limited are typed results. A throw means a bug.
- **Keeps nothing:** no storage. Your application holds each sign-in, and Billfold tells it when to save a new one.
- **The plumbing once:** retries, rate limits, token refresh and paging live in Billfold, the same for every system.

The connectors for QuickBooks Online, Xero and FreshBooks are on npm as `@billfold/quickbooks`, `@billfold/xero` and
`@billfold/freshbooks`, in test releases. The connectors for Sage Intacct, Sage Accounting and Zoho Books are
written and not released, because they have not been tried on a real company yet. More are planned. Billfold is not affiliated with or
endorsed by any of these vendors.

<br clear="right">

## Install

```sh
npm install @billfold/server
```

Node.js 22.18.0 or newer. Works with `import` and with `require`.

## Quick start

Amounts are whole numbers of the currency's smallest unit, so totals never drift by a cent:

```typescript
import { fromMinorUnits, toMinorUnits } from '@billfold/server';

toMinorUnits('19.99', 'USD'); // { ok: true, value: 1999 }
fromMinorUnits(1999, 'USD'); // { ok: true, value: '19.99' }
toMinorUnits('19.99', 'JPY').ok; // false: yen have no cents
```

## Keep a copy in sync

To keep a copy of the records, list what changed since your last sync, and save each record by its id:

- Note the time before a sync starts. Start the next one with `modifiedSince` 5 minutes before that time. An accounting
  system's list can be behind for a moment after a write, and the overlap catches what it missed.
- Deleted records come from `listDeleted`, where the accounting system has them.
- `capabilities` says for each type of record whether `modifiedSince` works. Where it does not, list all of them.

## Exports

| Export                                                                                        | What it does                                                                      |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `startSignIn`                                                                                 | Gives the address to send a user to, to link their company.                       |
| `finishSignIn`                                                                                | Turns what the user came back with into credentials to save, and their companies. |
| `signInAsApp`                                                                                 | Signs the app in with its own keys, where the accounting system allows it.        |
| `revokeSignIn`                                                                                | Ends a sign-in at the accounting system.                                          |
| `readWebhook`                                                                                 | Reads a webhook of the accounting system: what changed, and what to answer.       |
| `connect`                                                                                     | Opens a handle to the books of one company.                                       |
| `createLimiter`                                                                               | Makes a limiter that handles of one account or one app share.                     |
| `toMinorUnits`, `fromMinorUnits`                                                              | Turn a decimal amount into a whole number of minor units, and back.               |
| `LocalDate`, `Invoice`, `Contact` and the rest                                                | zod schemas of the unified model. Each type is `z.infer` of its schema.           |
| `@billfold/server/connector`                                                                  | What a connector package is written against.                                      |
| [`@billfold/server/testkit`](https://github.com/BlueRival/billfold/blob/main/docs/testkit.md) | Tests a connector, without a network and against a real test company.             |

## Links

- Home page: https://bluerival.com/oss/billfold
- Source: https://github.com/BlueRival/billfold
- Issues: https://github.com/BlueRival/billfold/issues

## License

MIT
