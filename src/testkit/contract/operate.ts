// Calls one operation of a handle with the input of a fixture.

import { z } from 'zod';
import { createError } from '../../model/errors';
import { LedgerQuery } from '../../model/operations';
import { NewAttachment } from '../../model/attachments';
import { err, ok } from '../../model/result';
import type { Result } from '../../model/result';
import { validate } from '../../runtime/validate';
import type { AnyOperation } from '../../runtime/capabilities';
import type { Connection } from '../../runtime/connection';
import { partOf } from '../client/parts';
import type { Part } from '../client/parts';
import type { Fixture, FixtureObject } from './fixtures';

/** The id that a call by id names when its fixture names none. The mock fetch answers whatever the id is. */
export const FIXTURE_ID = '1';

const AnObject = z.looseObject({});

/** What a call gave: a record, a page, or nothing. */
export type Outcome = Result<object | undefined>;

/** The input of a fixture, or no fields when it has none. */
export const inputOf = ({ input }: Fixture): object =>
  AnObject.safeParse(input).data ?? {};

const nothing = (answer: Result<void>): Outcome =>
  answer.ok ? ok(undefined) : answer;

/** What a call by id names. */
interface Named {
  readonly id: string;
  readonly attachmentId: string;
}

type Call = (part: Part, input: object, named: Named) => Promise<Outcome>;

async function addFile(
  { attachments }: Part,
  input: object,
  id: string,
): Promise<Outcome> {
  const file = validate(z.custom<object>().pipe(NewAttachment), input);
  return file.ok ? await attachments.add(id, file.value) : file;
}

/** Each operation, called on a part of the handle. */
const CALLS: Readonly<Record<AnyOperation, Call>> = {
  list: async (part, input) => await part.list(input),
  get: async (part, _input, { id }) => await part.get(id),
  create: async (part, input) => await part.create(input),
  update: async (part, input, { id }) => await part.update(id, input),
  void: async (part, _input, { id }) => await part.void(id),
  delete: async (part, _input, { id }) => nothing(await part.delete(id)),
  list_deleted: async (part, input) => await part.listDeleted(input),
  'attachments.list': async ({ attachments }, input, { id }) =>
    await attachments.list(id, input),
  'attachments.download': async (
    { attachments },
    _input,
    { id, attachmentId },
  ) => await attachments.download(id, attachmentId),
  'attachments.add': async (part, input, { id }) =>
    await addFile(part, input, id),
  'attachments.remove': async ({ attachments }, _input, { id, attachmentId }) =>
    nothing(await attachments.remove(id, attachmentId)),
};

async function onLedger(books: Connection, fixture: Fixture): Promise<Outcome> {
  const query = LedgerQuery.safeParse(fixture.input);
  return query.success
    ? await books.ledgerLines.list(query.data)
    : err(createError('validation_failed'));
}

/** Calls the operation of a fixture on its object. */
export async function operate(
  books: Connection,
  object: FixtureObject,
  fixture: Fixture,
): Promise<Outcome> {
  if (object === 'company') {
    return await books.company.get();
  }
  if (object === 'ledger_line') {
    return await onLedger(books, fixture);
  }
  return await CALLS[fixture.operation](
    partOf(books, object),
    inputOf(fixture),
    {
      id: fixture.id ?? FIXTURE_ID,
      attachmentId: fixture.attachmentId ?? FIXTURE_ID,
    },
  );
}

/** The objects that have a list. */
export type Listed = Exclude<FixtureObject, 'company'>;

/** Every item of a list, page after page, as the handle gives them. */
export async function walk(
  books: Connection,
  object: Listed,
  fixture: Fixture,
): Promise<readonly Outcome[]> {
  // Only a list whose first page came back is walked, so the input of a ledger is a valid query.
  const items =
    object === 'ledger_line'
      ? books.ledgerLines.all(LedgerQuery.parse(fixture.input))
      : partOf(books, object).all(inputOf(fixture));
  const found: Outcome[] = [];
  for await (const one of items) {
    found.push(one);
  }
  return found;
}
