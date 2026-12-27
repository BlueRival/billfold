# @billfold/server/testkit

`@billfold/server/testkit` tests a Billfold connector: without a request to the accounting system, and then against a real
test company.

It is for people who write a connector, the package that lets [Billfold](https://www.npmjs.com/package/@billfold/server) work
with one accounting system. An application that uses Billfold can use its mock network and mock clock in its own tests.

- **One suite for every connector:** the same checks run on each connector and on each version of a vendor's API.
- **No network:** the answers of the accounting system come from fixture files.
- **No waiting:** retries and rate limits run on a mock clock.
- **Any test framework:** each suite returns a list of faults, and your test asserts that it is empty.
- **Live runs:** one more suite uses a real test company the way an application would.

It is part of the `@billfold/server` package, so there is nothing more to install. An application that does not import it does
not load it.

## Quick start

This is the whole contract test of a connector, here with vitest:

```javascript
import { runConnectorContract } from '@billfold/server/testkit';
import { expect, test } from 'vitest';
import * as connectorModule from '../src/index.js';

test('the connector keeps the connector contract', async () => {
  const faults = await runConnectorContract({
    module: connectorModule,
    options: { clientId: 'client-1', clientSecret: 'secret-1' },
    fixtures: 'test/fixtures',
  });
  expect(faults).toEqual([]);
});
```

Each fault says where it is and what is wrong:

```json
{
  "path": "fixtures/v1/invoice",
  "message": "No `list` fixture has a success answer."
}
```

## Functions

| Export                                          | What it does                                                               |
| ----------------------------------------------- | -------------------------------------------------------------------------- |
| [`runConnectorContract`](#runconnectorcontract) | Checks a connector against the connector contract, on fixture files.       |
| [`runClientSuite`](#runclientsuite)             | Uses a real test company through a connection, and checks every answer.    |
| [`mockFetch`](#mockfetch)                       | A `fetch` that answers with what you give it, and keeps every request.     |
| [`FakeClock`](#fakeclock)                       | A mock clock that moves only when the test moves it.                       |
| [`mockLogger`](#mocklogger)                     | A logger that keeps every entry.                                           |
| [`signInLive`](#signinlive-and-openlive)        | Signs in to a real test company once, and saves the credentials to a file. |
| [`openLive`](#signinlive-and-openlive)          | Opens that company, and keeps the file up to date.                         |
| [`recordingFetch`](#recordingfetch)             | A `fetch` that adds each request and its answer to a file.                 |

It works with `import` and with `require`, and brings its own TypeScript types.

## runConnectorContract

It takes the namespace of the package, options that the connector accepts, and the folder of the fixtures. When the sign-in
of your connector keeps attributes of a company that its calls need, give them as `tenantAttributes`. When it
keeps attributes of the credentials, give those as `credentialAttributes`.

It checks what the connector says of itself first. Then it runs each fixture the way an application would make the call, and
checks what comes back, the request that was sent, paging, retries and token refresh, and that no name or message of the
vendor reaches the application. Each operation and each writable field that the connector lists needs a fixture, and a
missing one is a fault. [The connector contract](../.agents/connector-contract.md), section 10.1, describes every check.

### The fixture files

| File                                | What it holds                                                     |
| ----------------------------------- | ----------------------------------------------------------------- |
| `<adapter id>/<object>/<case>.json` | One call: its input, the answers, and the error that is expected. |
| `<adapter id>/company/<case>.json`  | The answer that describes the company.                            |
| `auth/exchange.json`                | The answer to the exchange of a sign-in.                          |
| `auth/refresh.json`                 | The answer to a token refresh.                                    |
| `auth/revoke.json`                  | The answer to the end of a sign-in.                               |

One call, `v1/invoice/not-found.json`:

```json
{
  "source": "https://example.com/docs/invoices",
  "operation": "get",
  "id": "41",
  "response": { "status": 404, "headers": {}, "body": { "error": "missing" } },
  "expected": { "code": "not_found", "retryable": false }
}
```

- `source` is the page of the vendor that the answer is from, or `sandbox` and the day it was recorded.
- `before` holds the answers to earlier requests of the same call, in order. `response` answers the last one.
- `request` is the body that the connector must send. Every write that works needs it: create, update, void and
  delete.
- An answer that is an error needs `expected`.

## runClientSuite

```javascript
const faults = await runClientSuite({
  open: () =>
    openLive({
      connector,
      options,
      companyId,
      credentialsFile: 'credentials.txt',
    }),
});
```

Use a test company, never a real one: the suite writes into it, and it cannot remove everything it makes. It reads
`capabilities()` of the connection, and then:

1. uses everything that is listed: each operation, field and report, and reads back what it wrote;
2. tries what is not listed, which must give `unsupported`;
3. causes the errors an application can cause, such as an unknown id, and checks their codes.

It does not know which connector it runs on, and it has no option to skip a check.

## mockFetch

```javascript
const network = mockFetch(() => ({ status: 200, body: { id: '41' } }));
const response = await network.fetch('https://api.example.com/invoices/41');
await response.json(); // { id: '41' }
network.sent[0].method; // 'GET'
network.sent[0].url; // 'https://api.example.com/invoices/41'
```

The function you pass gets each request. It returns a reply, `'no_network'` for a request that fails, or `'silence'` for one
that is never answered. Pass `network.fetch` as the `fetch` of `connect`.

## FakeClock

```javascript
const clock = new FakeClock();
const { signal } = new AbortController();
const waiting = clock.sleep(5000, signal).then(() => 'awake');
await clock.advance(5000);
await waiting; // 'awake'
clock.sleeping; // 0
```

It starts at 2026-01-01T00:00:00Z, or at the time you give it. `clock.run(work)` waits for a promise and moves the time on
whenever nothing else can happen, so a call with retries ends at once. Pass it as the `clock` of `connect`.

## mockLogger

```javascript
const logger = mockLogger();
logger.warn('adapter_retiring', { adapter: 'v1' });
logger.entries; // [{ level: 'warn', event: 'adapter_retiring', fields: { adapter: 'v1' } }]
```

Pass it as the `logger` of `connect`.

## signInLive and openLive

Sign in once, for example in a script of your own:

```javascript
const companies = await signInLive({
  connector,
  options: {
    clientId: process.env.CLIENT_ID,
    clientSecret: process.env.CLIENT_SECRET,
  },
  redirectUri: 'https://example.com/callback',
  credentialsFile: 'credentials.txt',
});
console.log(companies); // [{ companyId: '...', name: '...' }]
```

It prints an address. Open it, sign in to the test company, and paste the address that the browser ends on. The page there
may be an error, because nothing has to answer at `redirectUri`. The vendor must know that address as one of your app. Pass
`ask` to do this step without the terminal.

After that, `openLive` opens a company of the sign-in as often as you like:

```javascript
const connection = await openLive({
  connector,
  options,
  companyId,
  credentialsFile: 'credentials.txt',
});
```

It writes the file again after each token refresh, so let only one process use it at a time. It prints what Billfold logs, and
throws when the company cannot be opened. The file holds tokens: keep it out of your repository.

## recordingFetch

```javascript
const fetch = recordingFetch({
  path: 'exchanges.jsonl',
  signInUrls: ['https://auth.example.com/'],
});
```

It adds each request and its answer to the file, one JSON line each, with their times. It keeps no headers, and no body of an
address that starts with one of `signInUrls`, because those hold tokens. Name every address of the sign-in there. All other
bodies are kept whole: remove the data of the company before you make a fixture of them.

`openLive` records in the same way when you pass `record: { path, signInUrls }`.
