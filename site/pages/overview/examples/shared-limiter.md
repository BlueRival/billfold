## One limiter for several processes

Each process counts its own requests, so several together go over an accounting system's limits. This limiter keeps the
count in a file that they share. Pass one like it to `connect`. For several machines, use a database that all of them
reach.

```javascript Example of a limiter that several processes share
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';

function sharedLimiter(file) {
  // When a process stops in the middle of a request, that request counts no longer than this.
  const lostAfterMs = 120_000;
  const database = new DatabaseSync(file, { timeout: 5000 });
  database.exec(
    'CREATE TABLE IF NOT EXISTS uses (request TEXT, key TEXT, kind TEXT, ends INTEGER)',
  );
  const forget = database.prepare('DELETE FROM uses WHERE ends <= ?');
  const count = database.prepare(
    'SELECT count(*) AS uses FROM uses WHERE key = ?',
  );
  const add = database.prepare('INSERT INTO uses VALUES (?, ?, ?, ?)');
  const done = database.prepare(
    "DELETE FROM uses WHERE request = ? AND kind = 'concurrency'",
  );

  // Counts the request when it fits within all of its limits, and says whether it did.
  function take(request, limits) {
    database.exec('BEGIN IMMEDIATE');
    try {
      const now = Date.now();
      forget.run(now);
      const fits = limits.every(
        ({ key, rule }) => count.get(key).uses < rule.limit,
      );
      for (const { key, rule } of fits ? limits : []) {
        const lasts = rule.kind === 'rate' ? rule.windowMs : lostAfterMs;
        add.run(request, key, rule.kind, now + lasts);
      }
      database.exec('COMMIT');
      return fits;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    async acquire(limits, signal) {
      const request = randomUUID();
      signal.throwIfAborted();
      while (!take(request, limits)) {
        await wait(50, undefined, { signal });
      }
      return () => {
        done.run(request);
      };
    },
    close() {
      database.close();
    },
  };
}

const folder = mkdtempSync(join(tmpdir(), 'limiter-'));
const file = join(folder, 'limiter.db');
const one = sharedLimiter(file);
const other = sharedLimiter(file); // As a second process would.

const rule = { kind: 'rate', scope: 'tenant', limit: 2, windowMs: 500 };
const limits = [{ key: 'company-1', rule }];
const { signal } = new AbortController();
const start = Date.now();
for (const limiter of [one, other, other]) {
  const release = await limiter.acquire(limits, signal);
  release();
}
console.log(
  Date.now() - start >= 500 ? 'The third request waited.' : 'None waited.',
);
// The third request waited.

one.close();
other.close();
rmSync(folder, { recursive: true });
```
