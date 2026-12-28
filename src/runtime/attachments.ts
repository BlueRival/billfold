import { z } from 'zod';
import type { AttachmentHandler, AttachmentTarget } from '../contract/handlers';
import {
  Attachment,
  AttachmentContent,
  AttachmentQuery,
  NewAttachment,
} from '../model/attachments';
import type { AttachmentCapabilities } from '../model/attachments';
import type { RecordType } from '../model/objects';
import type { Page } from '../model/operations';
import { RemoteId } from '../model/primitives';
import type { Result } from '../model/result';
import type { CallOptions, Caller, Place } from './call';
import type { Issue } from './enforce';
import { allItems } from './pages';
import { runPage, runStep } from './step';
import { validate } from './validate';

/**
 * The files that are attached to the records of one type. `unsupported` for each operation that
 * `attachments` in the capabilities of the type does not list.
 */
export interface Attachments {
  /** Gives one page of the files of a record. */
  list(
    recordId: string,
    query?: AttachmentQuery,
    options?: CallOptions,
  ): Promise<Result<Page<Attachment>>>;
  /** Gives every file of a record, page after page. An error is the last thing it gives. */
  all(
    recordId: string,
    options?: CallOptions,
  ): AsyncGenerator<Result<Attachment>, void, undefined>;
  /** Gives what is in a file. */
  download(
    recordId: string,
    attachmentId: string,
    options?: CallOptions,
  ): Promise<Result<AttachmentContent>>;
  /**
   * Attaches a file to a record. It never takes the place of another file. After a lost answer,
   * list the files before adding it again.
   */
  add(
    recordId: string,
    file: NewAttachment,
    options?: CallOptions,
  ): Promise<Result<Attachment>>;
  remove(
    recordId: string,
    attachmentId: string,
    options?: CallOptions,
  ): Promise<Result<void>>;
}

const Listing = z.object({
  recordId: RemoteId,
  cursor: AttachmentQuery.unwrap().shape.cursor,
});
const Target = z.object({ recordId: RemoteId, attachmentId: RemoteId });
const Addition = z.object({ recordId: RemoteId, file: NewAttachment });
const NOTHING = z.void();
const noIssues = (): readonly Issue[] => [];

/** How many bytes a text in base64 stands for. */
const sizeOf = (base64: string): number =>
  (base64.length / 4) * 3 - (/=*$/.exec(base64.slice(-2))?.[0].length ?? 0);

/** A limit that a file is outside of. */
const brokenIf = (is: boolean, field: string, message: string) =>
  is ? [{ path: `file.${field}`, message }] : [];

/** What the connection cannot do with a file. */
function findRefused(
  { name, contentType, content }: NewAttachment,
  can: Partial<AttachmentCapabilities>,
): readonly Issue[] {
  const { maxBytes = Infinity, maxNameLength = Infinity, notInName = [] } = can;
  const { contentTypes = [contentType] } = can;
  const refused = notInName.filter(one => name.includes(one));
  return [
    ...brokenIf(
      name.length > maxNameLength,
      'name',
      `It can have ${String(maxNameLength)} characters at most.`,
    ),
    ...brokenIf(
      refused.length > 0,
      'name',
      `It cannot have these characters: ${refused.join(' ')}`,
    ),
    ...brokenIf(
      !contentTypes.includes(contentType),
      'contentType',
      'Files of this type cannot be added.',
    ),
    ...brokenIf(
      sizeOf(content) > maxBytes,
      'content',
      `It can have ${String(maxBytes)} bytes at most.`,
    ),
  ];
}

const toTarget = (
  recordId: string,
  attachmentId: string,
): Result<AttachmentTarget> => validate(Target, { recordId, attachmentId });

class AttachmentCalls implements Attachments {
  readonly #caller: Caller;
  readonly #type: RecordType;

  constructor(caller: Caller, type: RecordType) {
    this.#caller = caller;
    this.#type = type;
  }

  async list(
    recordId: string,
    query: AttachmentQuery = {},
    { signal }: CallOptions = {},
  ): Promise<Result<Page<Attachment>>> {
    return await runPage(this.#caller, {
      type: this.#type,
      operation: 'attachments.list',
      signal,
      input: validate(Listing, { ...query, recordId }),
      check: noIssues,
      send: async (place, { recordId: id, ...asked }) =>
        await this.#handler(place)?.list?.(place.ctx, id, asked),
      item: Attachment,
    });
  }

  all(
    recordId: string,
    options: CallOptions = {},
  ): AsyncGenerator<Result<Attachment>, void, undefined> {
    return allItems(
      async cursor =>
        await this.list(
          recordId,
          cursor === undefined ? {} : { cursor },
          options,
        ),
      undefined,
      {
        logger: this.#caller.services.logger,
        operation: `${this.#type}.attachments.list`,
      },
    );
  }

  async download(
    recordId: string,
    attachmentId: string,
    { signal }: CallOptions = {},
  ): Promise<Result<AttachmentContent>> {
    return await runStep(this.#caller, {
      type: this.#type,
      operation: 'attachments.download',
      signal,
      input: toTarget(recordId, attachmentId),
      check: noIssues,
      send: async (place, target) =>
        await this.#handler(place)?.download?.(place.ctx, target),
      answer: () => AttachmentContent,
    });
  }

  async add(
    recordId: string,
    file: NewAttachment,
    { signal }: CallOptions = {},
  ): Promise<Result<Attachment>> {
    return await runStep(this.#caller, {
      type: this.#type,
      operation: 'attachments.add',
      signal,
      input: validate(Addition, { recordId, file }),
      check: (asked, { attachments = {} }) =>
        findRefused(asked.file, attachments),
      send: async (place, asked) =>
        await this.#handler(place)?.add?.(
          place.ctx,
          asked.recordId,
          asked.file,
        ),
      answer: () => Attachment,
    });
  }

  async remove(
    recordId: string,
    attachmentId: string,
    { signal }: CallOptions = {},
  ): Promise<Result<void>> {
    return await runStep(this.#caller, {
      type: this.#type,
      operation: 'attachments.remove',
      signal,
      input: toTarget(recordId, attachmentId),
      check: noIssues,
      send: async (place, target) =>
        await this.#handler(place)?.remove?.(place.ctx, target),
      answer: () => NOTHING,
    });
  }

  #handler({ adapter }: Place): AttachmentHandler | undefined {
    return adapter.objects[this.#type]?.attachments;
  }
}

/** The operations on the files of one type of record. */
export const createAttachments = (
  caller: Caller,
  type: RecordType,
): Attachments => new AttachmentCalls(caller, type);
