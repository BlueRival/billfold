import { z } from 'zod';
import { ObjectType } from './operations';
import { TenantId } from './primitives';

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
  })
  .readonly();
export type Webhook = z.infer<typeof Webhook>;
