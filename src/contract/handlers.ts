import type {
  Attachment,
  AttachmentContent,
  AttachmentQuery,
  NewAttachment,
} from '../model/attachments';
import type { CompanyInfo } from '../model/company';
import type { LedgerLine } from '../model/journals';
import type { CreateOf, ReadOf, RecordType, UpdateOf } from '../model/objects';
import type {
  CreateOptions,
  DeletedQuery,
  DeletedRecord,
  LedgerQuery,
  ListQuery,
  Page,
  UpdateOptions,
} from '../model/operations';
import type { RemoteId } from '../model/primitives';
import type { Result } from '../model/result';
import type { CallContext } from './context';

/** One file of one record. */
export interface AttachmentTarget {
  readonly recordId: RemoteId;
  readonly attachmentId: RemoteId;
}

/**
 * What a connector can do with the files of one type of record. A method that is absent says that
 * the vendor cannot do it.
 */
export interface AttachmentHandler {
  list?(
    ctx: CallContext,
    recordId: RemoteId,
    query: AttachmentQuery,
  ): Promise<Result<Page<Attachment>>>;
  download?(
    ctx: CallContext,
    target: AttachmentTarget,
  ): Promise<Result<AttachmentContent>>;
  /** It never takes the place of another file. */
  add?(
    ctx: CallContext,
    recordId: RemoteId,
    file: NewAttachment,
  ): Promise<Result<Attachment>>;
  remove?(ctx: CallContext, target: AttachmentTarget): Promise<Result<void>>;
}

/**
 * What a connector can do with one type of record. A method that is absent says that the vendor
 * cannot do it. The input is checked before a method is called, and what it returns after.
 */
export interface ObjectHandler<R, C, U> {
  list?(ctx: CallContext, query: ListQuery): Promise<Result<Page<R>>>;
  get?(ctx: CallContext, id: RemoteId): Promise<Result<R>>;
  create?(
    ctx: CallContext,
    input: C,
    /** Core always gives it. */
    options?: CreateOptions,
  ): Promise<Result<R>>;
  update?(
    ctx: CallContext,
    id: RemoteId,
    changes: U,
    options: UpdateOptions,
  ): Promise<Result<R>>;
  void?(
    ctx: CallContext,
    id: RemoteId,
    options: UpdateOptions,
  ): Promise<Result<R>>;
  delete?(
    ctx: CallContext,
    id: RemoteId,
    options: UpdateOptions,
  ): Promise<Result<void>>;
  listDeleted?(
    ctx: CallContext,
    query: DeletedQuery,
  ): Promise<Result<Page<DeletedRecord>>>;
  /** Absent when no files can be attached to such a record. */
  readonly attachments?: AttachmentHandler;
}

export type HandlerOf<K extends RecordType> = ObjectHandler<
  ReadOf<K>,
  CreateOf<K>,
  UpdateOf<K>
>;

export type ObjectHandlers = { readonly [K in RecordType]?: HandlerOf<K> };

export interface CompanyHandler {
  get(ctx: CallContext): Promise<Result<CompanyInfo>>;
}

/** Reads every debit and credit of the books. */
export interface LedgerHandler {
  list(ctx: CallContext, query: LedgerQuery): Promise<Result<Page<LedgerLine>>>;
}
