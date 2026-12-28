// Attaches a file to a record of each type that takes files, reads it back and takes it away.

import type {
  AttachmentCapabilities,
  AttachmentOperation,
  NewAttachment,
} from '../../model/attachments';
import type { Fields } from './record';
import { idOf } from './session';
import type { Subject } from './session';

/** An id that no file has. */
const NO_FILE = '999999999';
const PLAIN = 'text/plain';

const toBase64 = (text: string): string =>
  Buffer.from(text, 'utf8').toString('base64');

/** A file that the connection can add. */
const fileFor = (
  { session }: Subject,
  { contentTypes = [PLAIN] }: AttachmentCapabilities,
): NewAttachment => ({
  name: `file-${session.kit.label()}.txt`,
  contentType: contentTypes.includes(PLAIN)
    ? PLAIN
    : (contentTypes[0] ?? PLAIN),
  content: toBase64('A file of the client suite.'),
});

/** The ids of every file of a record. Nothing when they cannot be read. */
async function listFiles(
  { session, type, part }: Subject,
  recordId: string,
): Promise<readonly string[] | undefined> {
  const ids: string[] = [];
  for await (const one of part.attachments.all(recordId)) {
    const file = session.findings.expectOk(`${type}.attachments.list`, one);
    if (file === undefined) {
      return undefined;
    }
    ids.push(file.id);
  }
  return ids;
}

/** Checks whether a file is among those of its record. */
async function checkListed(
  subject: Subject,
  { recordId, id }: Target,
  isThere: boolean,
): Promise<void> {
  const ids = await listFiles(subject, recordId);
  if (ids !== undefined && ids.includes(id) !== isThere) {
    const message = isThere
      ? 'A file that was added is not listed.'
      : 'A file that was removed is still listed.';
    subject.session.findings.add(`${subject.type}.attachments.list`, message);
  }
}

interface Target {
  readonly recordId: string;
  readonly id: string;
}

type Has = (operation: AttachmentOperation) => boolean;

async function checkDownload(
  { session: { findings }, type, part: { attachments } }: Subject,
  { recordId, id }: Target,
  content: string,
): Promise<void> {
  const path = `${type}.attachments.download`;
  const read = findings.expectOk(
    path,
    await attachments.download(recordId, id),
  );
  if (read !== undefined && read.content !== content) {
    findings.add(path, 'The file does not have the bytes that were added.');
  }
  const missing = await attachments.download(recordId, NO_FILE);
  findings.expectError(path, missing, { codes: ['not_found'] });
}

async function checkRemove(
  subject: Subject,
  target: Target,
  has: Has,
): Promise<void> {
  const { session, type, part } = subject;
  const { recordId, id } = target;
  const answer = await part.attachments.remove(recordId, id);
  session.findings.expectOk(`${type}.attachments.remove`, answer);
  if (answer.ok && has('list')) {
    await checkListed(subject, target, false);
  }
}

/** Checks that a file without a name is refused. */
async function checkNameless(
  { session: { findings }, type, part: { attachments } }: Subject,
  recordId: string,
  file: NewAttachment,
): Promise<void> {
  const path = `${type}.attachments.add`;
  const nameless = await attachments.add(recordId, { ...file, name: '' });
  findings.expectError(path, nameless, {
    codes: ['validation_failed'],
    fields: ['file.name'],
  });
}

/** Checks a type whose table says nothing of files: each call is refused. */
async function checkNoFiles({
  session: { findings },
  type,
  part: { attachments },
}: Subject): Promise<void> {
  const answer = await attachments.list(NO_FILE);
  findings.expectError(`${type}.attachments.list`, answer, {
    codes: ['unsupported'],
  });
}

/** Adds a file to a record, and does with it everything that the connection lists. */
async function useFile(
  subject: Subject,
  record: Fields,
  can: AttachmentCapabilities,
): Promise<void> {
  const { session, type, part } = subject;
  const has: Has = operation => can.operations.includes(operation);
  const recordId = idOf(record);
  const file = fileFor(subject, can);
  await checkNameless(subject, recordId, file);
  const made = session.findings.expectOk(
    `${type}.attachments.add`,
    await part.attachments.add(recordId, file),
  );
  if (made === undefined) {
    return;
  }
  const target = { recordId, id: made.id };
  if (has('list')) {
    await checkListed(subject, target, true);
  }
  if (has('download')) {
    await checkDownload(subject, target, file.content);
  }
  if (has('remove')) {
    await checkRemove(subject, target, has);
  }
}

/** Uses every operation on the files of one type of record. */
export async function checkAttachments(subject: Subject): Promise<void> {
  const { session, type, table } = subject;
  const { attachments } = table;
  if (attachments === undefined) {
    await checkNoFiles(subject);
    return;
  }
  const record = session.made(type).at(-1) ?? session.known(type).at(-1);
  if (record === undefined) {
    session.findings.add(
      `${type}.attachments`,
      'It cannot be checked, because there is no record.',
    );
    return;
  }
  if (attachments.operations.includes('add')) {
    await useFile(subject, record, attachments);
  } else if (attachments.operations.includes('list')) {
    await listFiles(subject, idOf(record));
  }
}
