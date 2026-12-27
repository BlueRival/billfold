import { z } from 'zod';
import type { WebhookSetup } from '../contract/webhook';
import { createError } from '../model/errors';
import { ObjectType } from '../model/operations';
import type { Capabilities } from '../model/operations';
import { err, ok } from '../model/result';
import type { Result } from '../model/result';
import { WebhookSecret } from '../model/webhooks';
import type { CallOptions, Caller, Place } from './call';
import { validate, validateAnswer } from './validate';

const Address = z.object({ address: z.url({ protocol: /^https$/ }) });
const Code = z.object({ code: z.string().min(1) });
const Nothing = z.void();

/** Where the accounting system sends its webhooks. */
export interface WebhookAddress {
  /** An https address of the host that gives each request to `readWebhook`. */
  readonly address: string;
}

/**
 * Turns the webhooks of the company on and off. `unsupported` when `capabilities().webhookSetup` is
 * left out: they are then turned on in the developer portal of the accounting system, if it has any.
 */
export interface Webhooks {
  /**
   * Asks for a webhook of every type of record that can have one. Calling it again asks for what is
   * missing. The system first sends requests to the address that `readWebhook` reads as `confirm`.
   */
  turnOn(input: WebhookAddress, options?: CallOptions): Promise<Result<void>>;
  /** Gives the system the code it sent. Store the secret, and give it to `readWebhook`. */
  confirm(
    input: { readonly code: string },
    options?: CallOptions,
  ): Promise<Result<WebhookSecret>>;
  /** Stops every webhook of the company to this address. */
  turnOff(input: WebhookAddress, options?: CallOptions): Promise<Result<void>>;
}

/** One operation of the setup. `I` is its checked input. */
interface Step<I, T> {
  readonly operation: string;
  readonly input: Result<I>;
  readonly signal: AbortSignal | undefined;
  readonly send: (
    setup: WebhookSetup,
    ctx: Place['ctx'],
    asked: { readonly input: I; readonly types: readonly ObjectType[] },
  ) => Promise<Result<T>>;
  readonly answer: z.ZodType<T>;
}

/** The types of records of this connection that the system sends webhooks for. */
const typesOf = ({ objects }: Capabilities): readonly ObjectType[] =>
  ObjectType.options.filter(type => objects[type]?.webhooks === true);

async function run<I, T>(
  caller: Caller,
  { operation, input, signal, send, answer }: Step<I, T>,
): Promise<Result<T>> {
  const { logger } = caller.services;
  return await caller.run({
    operation,
    signal,
    plan: can => {
      if (can.webhookSetup !== true) {
        return err(createError('unsupported'));
      }
      return input.ok
        ? ok({
            work: async ({ adapter: { webhookSetup }, ctx }) => {
              const asked = { input: input.value, types: typesOf(can) };
              const given =
                webhookSetup === undefined
                  ? err(createError('unsupported'))
                  : await send(webhookSetup, ctx, asked);
              return given.ok
                ? validateAnswer(answer, given.value, { logger, operation })
                : given;
            },
          })
        : input;
    },
  });
}

export const createWebhooks = (caller: Caller): Webhooks => ({
  turnOn: async (input, { signal } = {}) =>
    await run(caller, {
      operation: 'webhooks.turn_on',
      input: validate(Address, input),
      signal,
      send: async (setup, ctx, { input: { address }, types }) =>
        await setup.turnOn(ctx, { address, types }),
      answer: Nothing,
    }),
  confirm: async (input, { signal } = {}) =>
    await run(caller, {
      operation: 'webhooks.confirm',
      input: validate(Code, input),
      signal,
      send: async (setup, ctx, { input: { code } }) =>
        await setup.confirm(ctx, code),
      answer: WebhookSecret,
    }),
  turnOff: async (input, { signal } = {}) =>
    await run(caller, {
      operation: 'webhooks.turn_off',
      input: validate(Address, input),
      signal,
      send: async (setup, ctx, { input: { address } }) =>
        await setup.turnOff(ctx, address),
      answer: Nothing,
    }),
});
