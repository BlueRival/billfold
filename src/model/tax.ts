import { z } from 'zod';
import { Decimal, RemoteId } from './primitives';
import { SetupChange, SetupMeta } from './shared';

export const TaxRate = z
  .strictObject({
    ...SetupMeta,
    name: z.string().min(1),
    code: z.string().exactOptional(),
    /** The rate in effect: `8.25` is 8.25 percent. */
    ratePercent: Decimal,
    appliesTo: z
      .array(z.enum(['sales', 'purchases']))
      .readonly()
      .exactOptional(),
  })
  .readonly();
export type TaxRate = z.infer<typeof TaxRate>;

const Written = {
  name: z.string().min(1),
  ratePercent: Decimal.refine(
    percent => Number(percent) >= 0 && Number(percent) <= 100,
    'Give a percentage from 0 to 100.',
  ),
  /**
   * A tax rate that is there already. The written one takes its place in the tax return: the same tax
   * authority and kind of tax, for sales or for purchases. `capabilities()` says when it is needed.
   */
  reportedLikeId: RemoteId.exactOptional(),
};

export const TaxRateCreate = z.strictObject(Written).readonly();
export type TaxRateCreate = z.infer<typeof TaxRateCreate>;

export const TaxRateUpdate = z
  .strictObject({ ...Written, ...SetupChange })
  .exactPartial()
  .readonly();
export type TaxRateUpdate = z.infer<typeof TaxRateUpdate>;
