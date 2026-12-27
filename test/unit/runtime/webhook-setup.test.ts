import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import type { CallContext } from '../../../src/contract/context';
import type { WebhookSetup } from '../../../src/contract/webhook';
import { createError } from '../../../src/model/errors';
import { Capabilities } from '../../../src/model/operations';
import { err, ok } from '../../../src/model/result';
import type { Result } from '../../../src/model/result';
import type { WebhookSecret } from '../../../src/model/webhooks';
import type { Call, Caller } from '../../../src/runtime/call';
import { resolveServices } from '../../../src/runtime/services';
import { createWebhooks } from '../../../src/runtime/webhook-setup';
import { mockLogger } from '../../../src/testkit/logger';
import { fakeAdapter } from './fake-connector';

const NO_CONTEXT = z.custom<CallContext>(() => true).parse({});
const ADDRESS = 'https://host.test/webhooks';
const ENTRY = {
  operations: ['list'],
  fields: {},
  createModes: [],
  modifiedSince: 'reliable',
  deletedWithinDays: 30,
  optimisticConcurrency: false,
};
const CAN = Capabilities.parse({
  contactRoles: 'combined',
  currencies: 'any',
  objects: {
    account: ENTRY,
    invoice: { ...ENTRY, webhooks: true },
    contact: { ...ENTRY, webhooks: true },
  },
  reports: {},
  webhookSetup: true,
});

interface Parts {
  readonly can?: Capabilities;
  readonly given?: Result<WebhookSecret>;
  readonly hasSetup?: boolean;
}

/** The operations over a mock of the caller, and what the connector was asked. */
function setup({
  can = CAN,
  given = ok({ secret: 's1' }),
  hasSetup = true,
}: Parts = {}) {
  const asked: (readonly [string, object | string])[] = [];
  const webhookSetup: WebhookSetup = {
    turnOn: async (_ctx, input) => {
      asked.push(['on', input]);
      return await Promise.resolve(ok(undefined));
    },
    confirm: async (_ctx, code) => {
      asked.push(['confirm', code]);
      return await Promise.resolve(given);
    },
    turnOff: async (_ctx, address) => {
      asked.push(['off', address]);
      return await Promise.resolve(ok(undefined));
    },
  };
  const adapter = fakeAdapter(hasSetup ? { webhookSetup } : {});
  const caller: Caller = {
    capabilities: can,
    services: resolveServices({ logger: mockLogger() }),
    run: async <T>(call: Call<T>) => {
      const plan = call.plan(can);
      return plan.ok
        ? await plan.value.work({ ctx: NO_CONTEXT, adapter, wrap: one => one })
        : plan;
    },
  };
  return { webhooks: createWebhooks(caller), asked };
}

describe('turning webhooks on and off', () => {
  test('asks for every type of record of the connection that has them', async () => {
    const { webhooks, asked } = setup();
    expect(await webhooks.turnOn({ address: ADDRESS })).toEqual(ok(undefined));
    expect(asked).toEqual([
      ['on', { address: ADDRESS, types: ['contact', 'invoice'] }],
    ]);
  });

  test('gives the secret for the code that the system sent', async () => {
    const { webhooks, asked } = setup();
    expect(await webhooks.confirm({ code: '1 abc' })).toEqual(
      ok({ secret: 's1' }),
    );
    expect(asked).toEqual([['confirm', '1 abc']]);
  });

  test('stops those to one address', async () => {
    const { webhooks, asked } = setup();
    expect(await webhooks.turnOff({ address: ADDRESS })).toEqual(ok(undefined));
    expect(asked).toEqual([['off', ADDRESS]]);
  });

  test.each(['http://host.test/webhooks', 'webhooks'])(
    'refuses the address %s before anything is sent',
    async address => {
      const { webhooks, asked } = setup();
      const refused = {
        error: { code: 'validation_failed', issues: [{ path: 'address' }] },
      };
      expect(await webhooks.turnOn({ address })).toMatchObject(refused);
      expect(await webhooks.turnOff({ address })).toMatchObject(refused);
      expect(asked).toEqual([]);
    },
  );

  test('is unsupported where the system has no way to do it', async () => {
    const { webhookSetup, ...can } = CAN;
    expect(webhookSetup).toBe(true);
    const unsupported = err(createError('unsupported'));
    const none = setup({ can }).webhooks;
    expect(await none.turnOn({ address: ADDRESS })).toEqual(unsupported);
    const gone = setup({ hasSetup: false }).webhooks;
    expect(await gone.confirm({ code: 'a' })).toEqual(unsupported);
  });

  test('passes on a refusal, and no answer that is not in the contract', async () => {
    const refused = err(createError('permission_denied'));
    const { webhooks } = setup({ given: refused });
    expect(await webhooks.confirm({ code: 'a' })).toEqual(refused);
    const odd = setup({ given: ok({ secret: '' }) }).webhooks;
    expect(await odd.confirm({ code: 'a' })).toEqual(
      err(createError('response_invalid')),
    );
  });
});
