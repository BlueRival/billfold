import { z } from 'zod';
import { RemoteId } from './primitives';

/** A file that is attached to a record. `download` gives what is in it. */
export const Attachment = z
  .strictObject({
    id: RemoteId,
    /** As the accounting system has it. It is not checked, so never use it as a path on a disk. */
    name: z.string().min(1),
    /** For example `application/pdf`. Left out when the system does not say. */
    contentType: z.string().min(1).exactOptional(),
    /** In bytes. Left out when the system does not say. */
    size: z.int().nonnegative().exactOptional(),
  })
  .readonly();
export type Attachment = z.infer<typeof Attachment>;

/** What is in an attached file. */
export const AttachmentContent = z
  .strictObject({
    contentType: z.string().min(1).exactOptional(),
    /** The bytes of the file in base64. */
    content: z.base64(),
  })
  .readonly();
export type AttachmentContent = z.infer<typeof AttachmentContent>;

/** A file to attach to a record. */
export const NewAttachment = z
  .strictObject({
    /** With its ending, for example `receipt.pdf`. */
    name: z.string().regex(/^[^\p{Cc}/\\]+$/u),
    /** For example `application/pdf`. */
    contentType: z.string().regex(/^[\w.+-]+\/[\w.+-]+$/),
    /** The bytes of the file in base64: `buffer.toString('base64')`. */
    content: z.base64().min(1),
  })
  .readonly();
export type NewAttachment = z.infer<typeof NewAttachment>;

/** Asks for the files of a record. */
export const AttachmentQuery = z
  .strictObject({
    /** Where to go on: the `nextCursor` of the page before. */
    cursor: z.string().min(1).exactOptional(),
  })
  .readonly();
export type AttachmentQuery = z.infer<typeof AttachmentQuery>;

export const AttachmentOperation = z.enum([
  'list',
  'download',
  'add',
  'remove',
]);
export type AttachmentOperation = z.infer<typeof AttachmentOperation>;

/** What a connection can do with the files of one type of record. */
export const AttachmentCapabilities = z
  .strictObject({
    operations: z.array(AttachmentOperation).readonly(),
    /** The most bytes a file can have, when there is a limit. */
    maxBytes: z.int().positive().exactOptional(),
    /** The most files a record can have, when there is a limit. */
    maxPerRecord: z.int().positive().exactOptional(),
    /** The content types that can be added, when not all of them can. */
    contentTypes: z.array(z.string()).readonly().exactOptional(),
    /** The most characters a name can have, when there is a limit. */
    maxNameLength: z.int().positive().exactOptional(),
    /** The characters that a name cannot have, each on its own. */
    notInName: z.array(z.string().length(1)).readonly().exactOptional(),
  })
  .readonly();
export type AttachmentCapabilities = z.infer<typeof AttachmentCapabilities>;
