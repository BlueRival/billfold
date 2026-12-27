We've built the core of billfold and published test releases on [npm](https://www.npmjs.com/package/@billfold/server). We're still building the first connectors, for QuickBooks Online, Xero and FreshBooks. None of them is on npm yet.

Don't build on the test release yet. It can't connect to any accounting system, and anything in it can change before 1.0.0.

## Overview {#points}

### One interface for many systems

Your app will use one set of TypeScript types to read and write accounts, contacts, invoices, bills, payments, journals and financial reports across all supported accounting systems.

### Built for apps with many customers

Each customer will link their own company through the accounting system they already use. You'll use the same code to work with each company's books.

### What each accounting system supports

For each type of record, billfold lists what the system supports. You can check, for example, whether you can list just the invoices that changed. If the system can't do what you ask, billfold returns a typed "not supported" result.

### Where you keep sign-in credentials

Your app stores each customer's credentials and passes them to billfold. When the credentials change, billfold tells your app to save the new ones. The library has no storage of its own.

### Typed results and exceptions

Your app gets a typed result when a record isn't found, a request is rejected or you hit a rate limit. If billfold throws an exception, there's a bug.

### How billfold handles requests

For every accounting system, billfold retries requests, handles rate limits, refreshes tokens and fetches results a page at a time.
