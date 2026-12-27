import { z } from 'zod';
import { RemoteId } from './primitives';
import { SetupChange, SetupMeta } from './shared';

export const TrackingKind = z.enum([
  'class',
  'department',
  'location',
  'project',
  'custom',
]);
export type TrackingKind = z.infer<typeof TrackingKind>;

const CategoryFields = { name: z.string().min(1), kind: TrackingKind };

/** A way in which the company splits its figures, for example by department. */
export const TrackingCategory = z
  .strictObject({ ...SetupMeta, ...CategoryFields })
  .readonly();
export type TrackingCategory = z.infer<typeof TrackingCategory>;

export const TrackingCategoryCreate = z.strictObject(CategoryFields).readonly();
export type TrackingCategoryCreate = z.infer<typeof TrackingCategoryCreate>;

export const TrackingCategoryUpdate = z
  .strictObject({ ...CategoryFields, ...SetupChange })
  .exactPartial()
  .readonly();
export type TrackingCategoryUpdate = z.infer<typeof TrackingCategoryUpdate>;

const OptionFields = {
  categoryId: RemoteId,
  name: z.string().min(1),
  /** The option of the same category that this one is a part of. */
  parentId: RemoteId.exactOptional(),
};

/** One value of a tracking category, for example one department. */
export const TrackingOption = z
  .strictObject({ ...SetupMeta, ...OptionFields })
  .readonly();
export type TrackingOption = z.infer<typeof TrackingOption>;

export const TrackingOptionCreate = z.strictObject(OptionFields).readonly();
export type TrackingOptionCreate = z.infer<typeof TrackingOptionCreate>;

export const TrackingOptionUpdate = z
  .strictObject({ ...OptionFields, ...SetupChange })
  .exactPartial()
  .readonly();
export type TrackingOptionUpdate = z.infer<typeof TrackingOptionUpdate>;
