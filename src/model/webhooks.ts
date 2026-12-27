import { z } from 'zod';
import { ObjectType } from './operations';
import { TenantId } from './primitives';

/** What to give to `webhooks.confirm`, so that the accounting system starts to send webhooks. */
export const WebhookConfirm = z
  .strictObject({
    companyId: TenantId,
    /** It can hold the secret, so do not log it. */
    code: z.string().min(1),
  })
  .readonly();
export type WebhookConfirm = z.infer<typeof WebhookConfirm>;

/** What the accounting system signs its webhooks with. */
export const WebhookSecret = z
  .strictObject({ secret: z.string().min(1) })
  .readonly();
export type WebhookSecret = z.infer<typeof WebhookSecret>;

/** What a webhook says: which types of records changed in which company. */
export const Webhook = z
  .strictObject({
    /** What to answer the request with, whatever `changes` holds. */
    reply: z
      .strictObject({
        status: z.union([z.literal(200), z.literal(401)]),
        body: z.string(),
      })
      .readonly(),
    /**
     * Read these types again, with `modifiedSince` where they have it. Empty when the webhook says
     * nothing about records, or was not sent by the accounting system.
     */
    changes: z
      .array(
        z
          .strictObject({
            companyId: TenantId,
            types: z.array(ObjectType).min(1).readonly(),
          })
          .readonly(),
      )
      .readonly(),
    /**
     * The system asks whether the address is yours. Give the code to `webhooks.confirm` of a
     * connection to this company. Nobody signs this request, and a false code is refused there.
     */
    confirm: WebhookConfirm.exactOptional(),
  })
  .readonly();
export type Webhook = z.infer<typeof Webhook>;
