import { Buffer } from 'node:buffer';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Connector } from '../contract/connector';
import type { Logger } from '../contract/logger';
import type { WebhookContent, WebhookRequest } from '../contract/webhook';
import { createError } from '../model/errors';
import { ObjectType } from '../model/operations';
import type { Options } from '../model/options';
import { TenantId } from '../model/primitives';
import { err, ok } from '../model/result';
import type { Result } from '../model/result';
import type { Webhook } from '../model/webhooks';
import { guard } from './guard';
import { resolveServices } from './services';
import type { ServiceOptions } from './services';
import { configure } from './setup';
import { validate, validateAnswer } from './validate';

const Values = z
  .record(
    z.string(),
    z.union([z.string(), z.array(z.string()).readonly()]).optional(),
  )
  .readonly();

const Input = z.object({
  secret: z.string().min(1),
  headers: Values,
  query: Values.default({}),
  // Text that was parsed and written again has another signature, so an object is refused.
  body: z.custom<string | ArrayLike<number>>(
    value => typeof value === 'string' || value instanceof Uint8Array,
    'Give the text or the bytes as they arrived.',
  ),
});

export interface ReadWebhookArguments
  extends ServiceOptions, Readonly<z.input<typeof Input>> {
  readonly connector: Connector;
  readonly options: Options;
}

const Content = z.strictObject({
  changes: z
    .array(
      z.strictObject({
        tenantId: TenantId,
        types: z.array(ObjectType).readonly(),
      }),
    )
    .readonly(),
  answer: z.string().exactOptional(),
});

/** The values by name in small letters. Several values of one name become one text. */
const flatten = (
  values: z.infer<typeof Values>,
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    Object.entries(values).flatMap(([name, value]) =>
      value === undefined
        ? []
        : [[name.toLowerCase(), [value].flat().join(', ')]],
    ),
  );

/** The changed types of each company, each once. */
function changesOf(changes: WebhookContent['changes']): Webhook['changes'] {
  const byCompany = new Map<TenantId, Set<ObjectType>>();
  for (const { tenantId, types } of changes) {
    const known = byCompany.get(tenantId) ?? [];
    byCompany.set(tenantId, new Set([...known, ...types]));
  }
  return [...byCompany]
    .filter(([, types]) => types.size > 0)
    .map(([companyId, types]) => ({ companyId, types: [...types] }));
}

/** Whether two signatures in base64 are the same. */
function isSame(signature: string, expected: string): boolean {
  const given = Buffer.from(signature, 'base64');
  const right = Buffer.from(expected, 'base64');
  // Each wrong signature takes the same time, so the time says nothing about the right one.
  return given.length === right.length && timingSafeEqual(given, right);
}

/** The body as text, and the checks of a signature: of its bytes, or of a text made from it. */
function readBody(
  body: string | ArrayLike<number>,
): Pick<WebhookRequest, 'body' | 'isSigned' | 'isTextSigned'> {
  const bytes = Buffer.from(
    typeof body === 'string' ? new TextEncoder().encode(body) : body,
  );
  return {
    body: bytes.toString('utf8'),
    isSigned: (signature = '', secret) =>
      isSame(
        signature,
        createHmac('sha256', secret).update(bytes).digest('base64'),
      ),
    isTextSigned: (text, signature = '', secret) =>
      isSame(
        signature,
        createHmac('sha256', secret).update(text).digest('base64'),
      ),
  };
}

/** What the host gets of what the connector read. */
function toWebhook(
  read: Result<WebhookContent>,
  logger: Logger,
): Result<Webhook> {
  if (!read.ok) {
    return read.error.code === 'permission_denied'
      ? ok({ reply: { status: 401, body: '' }, changes: [] })
      : read;
  }
  const told = { logger, operation: 'webhook' };
  const content = validateAnswer(Content, read.value, told);
  return content.ok
    ? ok({
        reply: { status: 200, body: content.value.answer ?? '' },
        changes: changesOf(content.value.changes),
      })
    : content;
}

/**
 * Reads a webhook: whether the accounting system sent it, what to answer, and what changed. It
 * sends nothing. `unsupported` when the connector reads no webhooks.
 */
export async function readWebhook(
  args: ReadWebhookArguments,
): Promise<Result<Webhook>> {
  const { logger } = resolveServices(args);
  return await guard<Webhook>(logger, () => {
    const configured = configure(args.connector, args.options);
    if (!configured.ok) {
      return configured;
    }
    const { webhooks } = configured.value;
    if (webhooks === undefined) {
      return err(createError('unsupported'));
    }
    const input = validate(Input, args);
    if (!input.ok) {
      return input;
    }
    const { headers, query, body, secret } = input.value;
    const request = {
      headers: flatten(headers),
      query: flatten(query),
      ...readBody(body),
    };
    return toWebhook(webhooks.read(request, secret), logger);
  });
}
