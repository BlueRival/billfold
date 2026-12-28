// Gives an estimate or a purchase order each status that the connection can write.

import type { RecordType } from '../../model/objects';
import { can, idOf, textIn, versionOf } from './session';
import type { Subject } from './session';
import { SAMPLES } from './samples';
import { createSpare } from './writes';

/** Every status that an update can write. The last one opens the record again. */
const STATUSES: Readonly<Partial<Record<RecordType, readonly string[]>>> = {
  estimate: ['accepted', 'declined', 'invoiced', 'closed', 'open'],
  purchase_order: ['closed', 'open'],
};

function writableIn({ type, table }: Subject): readonly string[] {
  const { update, values } = table.fields['status'] ?? {};
  return update === 'optional'
    ? (STATUSES[type] ?? []).filter(one => values?.includes(one) ?? true)
    : [];
}

/** Checks on one record that each status can follow the one before it. */
export async function checkStatuses(subject: Subject): Promise<void> {
  const { session, type, part } = subject;
  const { findings } = session;
  const statuses = writableIn(subject);
  if (statuses.length === 0 || !can(subject, 'create')) {
    return;
  }
  let record = await createSpare(subject, 'update', SAMPLES[type]);
  for (const status of statuses) {
    if (record === undefined) {
      return;
    }
    const options = versionOf(subject, record);
    const answer = await part.update(idOf(record), { status }, options);
    record = findings.expectOk(`${type}.update.status`, answer);
    if (record !== undefined && textIn(record, 'status') !== status) {
      const message = `It was written as ${status} and reads back as ${textIn(record, 'status')}.`;
      findings.add(`${type}.update.status`, message);
    }
  }
}
