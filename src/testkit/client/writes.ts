// Uses every operation that changes the books, and reads back what was written.

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Operation } from '../../model/operations';
import type { Result } from '../../model/result';
import { tableFor } from '../../runtime/enforce';
import type { Write } from '../../runtime/enforce';
import { placesOf } from '../../runtime/places';
import { canWrite, findDifferences, isInUse, keep, toFields } from './record';
import type { Fields } from './record';
import { PAID, SAMPLES } from './samples';
import type { Kit, Make } from './samples';
import { can, idOf, subjectOf, textIn, timeOf, versionOf } from './session';
import type { Subject } from './session';

interface Wanted {
  readonly make: Make;
  readonly kit: Kit;
  readonly write: Write;
}

/** A sample of what the connection can write. */
export const sampleOf = ({ table }: Subject, wanted: Wanted): Fields =>
  keep(toFields(wanted.make(wanted.kit)), table, wanted.write);

const modeOf = (record: Fields): 'draft' | 'posted' | undefined => {
  const { post } = record;
  if (typeof post !== 'boolean') {
    return undefined;
  }
  return post ? 'posted' : 'draft';
};

/** The fields of a sample that have a value the connection cannot write. */
export function refusedIn(
  sample: Fields,
  { table, session }: Subject,
): readonly string[] {
  const { createModes, fields } = tableFor(table, sample);
  const mode = modeOf(sample);
  const isBoth = sample['isCustomer'] === true && sample['isVendor'] === true;
  return [
    ...placesOf(sample)
      .filter(({ value, field }) => {
        const { values } = fields[field] ?? {};
        const isValue = typeof value === 'string' || typeof value === 'boolean';
        return isValue && values?.includes(String(value)) === false;
      })
      .map(({ field }) => field),
    ...(mode === undefined || createModes.includes(mode) ? [] : ['post']),
    ...(isBoth && session.can.contactRoles === 'separate'
      ? ['isCustomer', 'isVendor']
      : []),
  ];
}

interface Answered {
  readonly written: Fields;
  readonly read: Fields;
}

/** Checks that a record reads back as it was written. */
function checkRead(
  { session, table }: Subject,
  path: string,
  { written, read }: Answered,
): void {
  const { findings } = session;
  findings.addAll(path, findDifferences(written, read, table));
  const mode = modeOf(written);
  const isDraft = read['status'] === 'draft';
  if (mode !== undefined && isDraft !== (mode === 'draft')) {
    const message = `It was written as ${mode} and its status is ${textIn(read, 'status')}.`;
    findings.add(`${path}.status`, message);
  }
}

/** Checks the answer to a write, and then the record as it is read on its own. */
async function checkWritten(
  subject: Subject,
  operation: Write,
  { written, read }: Answered,
): Promise<void> {
  const { session, type, part } = subject;
  checkRead(subject, `${type}.${operation}`, { written, read });
  if (can(subject, 'get')) {
    const answer = await part.get(idOf(read));
    const again = session.findings.expectOk(`${type}.get`, answer);
    if (again !== undefined) {
      checkRead(subject, `${type}.get`, { written, read: again });
    }
  }
}

/** A change of every field of a record. A draft is posted at the same time. */
function changesOf(subject: Subject, make: Make, { post }: Fields): Fields {
  const { kit } = subject.session;
  const sample = sampleOf(subject, { make, kit, write: 'update' });
  const isPosted =
    post === false && subject.table.createModes.includes('posted');
  return isPosted ? { ...sample, post: true } : sample;
}

/** What came of an update: the record as it is now, and whether it changed or was in use. */
interface Updated {
  readonly last: Fields;
  readonly outcome?: 'changed' | 'in_use';
}

/** Whether a record has been used, such as a credit allocated to a document. */
const isUsed = ({ allocations }: Fields): boolean =>
  Array.isArray(allocations) && allocations.length > 0;

/** Checks that the old version of a record that was changed cannot be changed any more. */
async function checkStale(
  subject: Subject,
  old: Fields,
  changes: Fields,
): Promise<void> {
  const { session, type, part, table } = subject;
  if (table.optimisticConcurrency) {
    const options = versionOf(subject, old);
    const late = await part.update(idOf(old), changes, options);
    session.findings.expectError(`${type}.update.expectedVersion`, late, {
      codes: ['conflict'],
    });
  }
}

/**
 * Changes a new record, and checks that its old version cannot be changed any more. A system
 * may lock a record that has been used, and refuse the change as in use.
 */
async function update(
  subject: Subject,
  make: Make,
  { written, read }: Answered,
): Promise<Updated> {
  const { session, type, part } = subject;
  const { findings } = session;
  const changes = changesOf(subject, make, written);
  const options = versionOf(subject, read);
  const answer = await part.update(idOf(read), changes, options);
  if (isUsed(read) && isInUse(answer)) {
    return { last: read, outcome: 'in_use' };
  }
  const updated = findings.expectOk(`${type}.update`, answer);
  if (updated === undefined) {
    return { last: read };
  }
  session.use('update', type, changes);
  await checkWritten(subject, 'update', {
    // What an update leaves out has to stay as it was.
    written: { ...written, ...changes },
    read: updated,
  });
  await checkStale(subject, read, changes);
  return { last: updated, outcome: 'changed' };
}

/** The accounts of a sample that the answer to it says cannot be used. */
function refusedAccounts(
  sample: Fields,
  answer: Result<Fields>,
): readonly string[] {
  if (answer.ok || answer.error.reason !== 'account_not_allowed') {
    return [];
  }
  const paths = answer.error.issues?.map(({ path }) => path) ?? [];
  return placesOf(sample).flatMap(({ path, value }) =>
    typeof value === 'string' && paths.includes(path) ? [value] : [],
  );
}

/**
 * Creates a sample. A system may keep an account for itself, such as the one for the sales taxes
 * paid, and no field says which. When it refuses one, the sample is made again with another.
 */
async function create(subject: Subject, make: Make, sample: Fields) {
  const { session, part } = subject;
  const { kit } = session;
  let written = sample;
  let answer = await part.create(written);
  while (session.leaveOutAccounts(refusedAccounts(written, answer))) {
    written = sampleOf(subject, { make, kit, write: 'create' });
    answer = await part.create(written);
  }
  return { written, answer };
}

/** Writes one sample, and reads it back. */
async function write(
  subject: Subject,
  make: Make,
  sample: Fields,
): Promise<Updated> {
  const { session, type } = subject;
  const { written, answer } = await create(subject, make, sample);
  const read = session.findings.expectOk(`${type}.create`, answer);
  if (read === undefined) {
    return { last: written };
  }
  session.use('create', type, written);
  await checkWritten(subject, 'create', { written, read });
  const updated = can(subject, 'update')
    ? await update(subject, make, { written, read })
    : { last: read };
  session.rememberMade(type, updated.last);
  return updated;
}

/** Tries one sample. One with a value that the connection does not list must be refused. */
async function tryOne(subject: Subject, make: Make): Promise<Updated> {
  const { session, type, part } = subject;
  const { findings, kit } = session;
  const written = sampleOf(subject, { make, kit, write: 'create' });
  const fields = refusedIn(written, subject);
  if (fields.length === 0) {
    return await write(subject, make, written);
  }
  const answer = await part.create(written);
  const wanted = { codes: ['unsupported'], fields } as const;
  findings.expectError(`${type}.create`, answer, wanted);
  return { last: written };
}

const UNCHECKED = 'It cannot be checked, because nothing can be created.';

/**
 * A sample that nothing uses: a system may lock a record that has been used, such as a credit
 * allocated to a document, so the record made to be voided or deleted carries no allocations.
 * A record that must have them, such as a payment, keeps them.
 */
function unused(sample: Fields, { table }: Subject): Fields {
  const { allocations } = tableFor(table, sample).fields;
  return 'allocations' in sample && allocations?.create !== 'required'
    ? { ...sample, allocations: [] }
    : sample;
}

/** The first sample that the connection can write. */
function sampleFor(
  subject: Subject,
  makes: readonly Make[],
): Fields | undefined {
  const { kit } = subject.session;
  return makes
    .map(make => sampleOf(subject, { make, kit, write: 'create' }))
    .flatMap(one => [unused(one, subject), one])
    .find(one => refusedIn(one, subject).length === 0);
}

const Allocations = z.array(z.record(z.string(), z.json()));

/** The first sample with allocations that the connection can write, for another amount. */
function usedSample(subject: Subject, amount: number): Fields | undefined {
  const { kit } = subject.session;
  const sample = SAMPLES[subject.type]
    .map(make => sampleOf(subject, { make, kit, write: 'create' }))
    .find(one => isUsed(one) && refusedIn(one, subject).length === 0);
  return sample === undefined
    ? undefined
    : {
        ...sample,
        ...('amount' in sample ? { amount } : {}),
        allocations: Allocations.parse(sample['allocations']).map(one => ({
          ...one,
          amount,
        })),
      };
}

/** Creates a record to take away again. Nothing else is made to depend on it. */
export async function createSpare(
  subject: Subject,
  operation: 'void' | 'delete' | 'update',
  makes: readonly Make[],
): Promise<Fields | undefined> {
  const { session, type, part } = subject;
  const { findings } = session;
  const sample = sampleFor(subject, makes);
  if (sample === undefined) {
    findings.add(`${type}.${operation}`, UNCHECKED);
    return undefined;
  }
  return findings.expectOk(`${type}.create`, await part.create(sample));
}

/** Sends one create twice with the same key, which must make one record. */
async function sendTwice(subject: Subject, sample: Fields): Promise<void> {
  const { session, type, part } = subject;
  const { findings } = session;
  const path = `${type}.create.key`;
  const options = { key: randomUUID() };
  const first = findings.expectOk(path, await part.create(sample, options));
  const again = findings.expectOk(path, await part.create(sample, options));
  if (first === undefined || again === undefined) {
    return;
  }
  session.rememberMade(type, first);
  if (idOf(first) !== idOf(again)) {
    findings.add(path, 'The same key made a second record.');
  }
}

/** Makes a document that a record of this type can pay. Nothing where none can be created. */
async function makePaid({
  session,
  type,
}: Subject): Promise<Fields | undefined> {
  const paidType = PAID[type];
  if (paidType === undefined) {
    return undefined;
  }
  const paid = subjectOf(session, paidType);
  // Where none can be created, there is no mode to create it in, and so no sample.
  const sample = sampleFor(paid, SAMPLES[paidType]);
  if (sample === undefined) {
    return undefined;
  }
  const answer = await paid.part.create(sample);
  const made = session.findings.expectOk(`${paidType}.create`, answer);
  if (made !== undefined) {
    session.rememberMade(paidType, made);
  }
  return made;
}

/**
 * A payment or a credit that pays more than half of a new document, so that the same amount a
 * second time is more than the document still owes. Nothing where the connection cannot write one.
 */
async function payingSample(subject: Subject): Promise<Fields | undefined> {
  const made = await makePaid(subject);
  return made === undefined
    ? undefined
    : usedSample(subject, Math.floor(Number(made['balance']) / 2) + 1);
}

/** Checks that a create can be sent again with its key. */
async function checkKey(subject: Subject): Promise<void> {
  const { session, type } = subject;
  const sample = sampleFor(subject, SAMPLES[type]);
  if (sample === undefined) {
    session.findings.add(`${type}.create.key`, UNCHECKED);
    return;
  }
  await sendTwice(subject, sample);
  const paying = await payingSample(subject);
  if (paying !== undefined) {
    await sendTwice(subject, paying);
  }
}

async function checkVoid(subject: Subject): Promise<void> {
  const { session, type, part } = subject;
  const { findings } = session;
  const spare = await createSpare(subject, 'void', SAMPLES[type]);
  if (spare === undefined) {
    return;
  }
  const answer = await part.void(idOf(spare), versionOf(subject, spare));
  const voided = findings.expectOk(`${type}.void`, answer);
  if (voided !== undefined && voided['status'] !== 'void') {
    findings.add(`${type}.void.status`, 'The status must be void.');
  }
}

type DeletedPage = Awaited<ReturnType<Subject['part']['listDeleted']>>;

interface DeletedQuery {
  readonly since: string;
  readonly cursor?: string;
}

/** Reads the deleted records page by page, until one of them is the record or there is no more. */
async function isListed(
  { session, type, part }: Subject,
  id: string,
  since: string,
): Promise<boolean | undefined> {
  let query: DeletedQuery | undefined = { since };
  while (query !== undefined) {
    const answer: DeletedPage = await part.listDeleted(query);
    const page = session.findings.expectOk(`${type}.list_deleted`, answer);
    if (page === undefined) {
      return undefined;
    }
    if (page.items.some(one => one.id === id)) {
      return true;
    }
    const { nextCursor: cursor } = page;
    query = cursor === undefined ? undefined : { since, cursor };
  }
  return false;
}

/** Checks that a deleted record is listed as one. */
async function checkDeleted(subject: Subject, spare: Fields): Promise<void> {
  const { session, type } = subject;
  const { findings } = session;
  const path = `${type}.list_deleted`;
  // Where its own type has no time, that of a record the run made before does as well.
  const since = timeOf(spare) ?? session.lastTime;
  if (since === undefined) {
    findings.add(path, 'The records have no time to list the deleted ones by.');
    return;
  }
  if ((await isListed(subject, idOf(spare), since)) === false) {
    findings.add(path, 'A record that was deleted is not listed.');
  }
}

async function checkDelete(subject: Subject): Promise<void> {
  const { session, type, part } = subject;
  const { findings } = session;
  // The last samples are drafts, which can be deleted where a posted record cannot.
  const makes = SAMPLES[type].toReversed();
  const spare = await createSpare(subject, 'delete', makes);
  if (spare === undefined) {
    return;
  }
  const answer = await part.delete(idOf(spare), versionOf(subject, spare));
  findings.expectOk(`${type}.delete`, answer);
  if (!answer.ok) {
    return;
  }
  if (can(subject, 'get')) {
    const gone = await part.get(idOf(spare));
    findings.expectError(`${type}.delete`, gone, { codes: ['not_found'] });
  }
  if (can(subject, 'list_deleted')) {
    await checkDeleted(subject, spare);
  }
}

/** A status is written on its own: by `checkStatuses`, or when the run ends by `archiveMade`. */
const isStatus = (field: string, one: Write): boolean =>
  field === 'status' && one === 'update';

/** Names each field that can be written and that no sample had a value for. */
function checkUse({ session, type, table }: Subject): void {
  const writes = (['create', 'update'] as const).filter(one =>
    table.operations.includes(one),
  );
  for (const one of writes) {
    const missed = Object.keys(table.fields).filter(
      field =>
        canWrite(table.fields, field, one) &&
        !isStatus(field, one) &&
        !session.isUsed(one, type, field),
    );
    for (const field of missed) {
      session.findings.add(
        `${type}.${one}.${field}`,
        'It was never written. The company has nothing to put here.',
      );
    }
  }
}

const CHANGES: readonly Operation[] = [
  'update',
  'void',
  'delete',
  'list_deleted',
];

/**
 * Tries every sample of a type. At least one update has to work, if any was tried. A system may
 * settle a document by itself, for example with a new credit, so each sample that can pay a
 * document gets one that was made just before it.
 */
async function trySamples(subject: Subject): Promise<void> {
  const { session, type, table } = subject;
  const isPaying = canWrite(table.fields, 'allocations', 'create');
  const outcomes: Updated['outcome'][] = [];
  for (const make of SAMPLES[type]) {
    if (isPaying) {
      await makePaid(subject);
    }
    outcomes.push((await tryOne(subject, make)).outcome);
  }
  if (outcomes.includes('in_use') && !outcomes.includes('changed')) {
    const message =
      'Every record was refused as in use, so no update was checked.';
    session.findings.add(`${type}.update`, message);
  }
}

/** Uses every operation that changes records of one type. */
export async function checkWrites(subject: Subject): Promise<void> {
  const { session, type } = subject;
  if (!can(subject, 'create')) {
    for (const operation of CHANGES.filter(one => can(subject, one))) {
      session.findings.add(`${type}.${operation}`, UNCHECKED);
    }
    return;
  }
  await trySamples(subject);
  checkUse(subject);
  if (subject.table.createKeySeconds !== undefined) {
    await checkKey(subject);
  }
  if (can(subject, 'void')) {
    await checkVoid(subject);
  }
  if (can(subject, 'delete')) {
    await checkDelete(subject);
  }
}
