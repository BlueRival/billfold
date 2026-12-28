import { describe, expect, test } from 'vitest';
import type { AttachmentHandler } from '../../../src/contract/handlers';
import type { CallContext } from '../../../src/contract/context';
import type {
  AttachmentCapabilities,
  NewAttachment,
} from '../../../src/model/attachments';
import { Attachment } from '../../../src/model/attachments';
import { Capabilities } from '../../../src/model/operations';
import { ok } from '../../../src/model/result';
import { createAttachments } from '../../../src/runtime/attachments';
import type { Call, Caller } from '../../../src/runtime/call';
import { resolveServices } from '../../../src/runtime/services';
import { mockLogger } from '../../../src/testkit/logger';
import { z } from 'zod';
import { fakeAdapter } from './fake-connector';

const NO_CONTEXT = z.custom<CallContext>(() => true).parse({});
const FILE: NewAttachment = {
  name: 'receipt.pdf',
  contentType: 'application/pdf',
  content: Buffer.from('%PDF').toString('base64'),
};
const made = (id: string) => Attachment.parse({ id, name: 'receipt.pdf' });

/** The cursor of the connector, out of the one that the host has. */
const cursorOf = (cursor: string | undefined) =>
  cursor === undefined ? {} : { cursor: cursor.slice('host-'.length) };

/** The files of invoices over a mock of the caller, and what the connector was asked. */
function setup(
  can: Partial<AttachmentCapabilities> | 'none' = {},
  handler: AttachmentHandler = {},
) {
  const capabilities = Capabilities.parse({
    contactRoles: 'combined',
    currencies: 'any',
    objects: {
      invoice: {
        operations: ['get'],
        fields: {},
        createModes: [],
        modifiedSince: 'none',
        optimisticConcurrency: false,
        ...(can === 'none'
          ? {}
          : {
              attachments: {
                operations: ['list', 'download', 'add', 'remove'],
                ...can,
              },
            }),
      },
    },
    reports: {},
  });
  const names: string[] = [];
  const adapter = fakeAdapter({
    objects: { invoice: { attachments: handler } },
  });
  const caller: Caller = {
    capabilities,
    services: resolveServices({ logger: mockLogger() }),
    run: async <T>(call: Call<T>) => {
      names.push(call.operation);
      const planned = call.plan(capabilities);
      return planned.ok
        ? await planned.value.work({
            adapter,
            ctx: NO_CONTEXT,
            wrap: cursor => `host-${cursor}`,
            ...cursorOf(planned.value.cursor),
          })
        : planned;
    },
  };
  return { files: createAttachments(caller, 'invoice'), names };
}

const errorOf = (answer: Awaited<ReturnType<typeof add>>) =>
  answer.ok
    ? 'ok'
    : [answer.error.code, ...(answer.error.issues ?? []).map(one => one.path)];

const add = async (
  can: Partial<AttachmentCapabilities>,
  change: Partial<NewAttachment> = {},
) =>
  await setup(can, {
    add: async () => await Promise.resolve(ok(made('1'))),
  }).files.add('7', { ...FILE, ...change });

describe('the files of a record', () => {
  test('are refused where the table does not name them', async () => {
    const { files } = setup('none');
    const { files: some } = setup({ operations: ['list'] });
    expect(await files.list('7')).toMatchObject({
      error: { code: 'unsupported' },
    });
    expect(await some.remove('7', '1')).toMatchObject({
      error: { code: 'unsupported' },
    });
  });

  test('are read page after page, each with the cursor of the connector', async () => {
    const asked: (string | undefined)[] = [];
    const { files, names } = setup(
      {},
      {
        list: async (_ctx, _id, { cursor }) => {
          asked.push(cursor);
          return await Promise.resolve(
            ok(
              cursor === undefined
                ? { items: [made('1')], nextCursor: 'next' }
                : { items: [made('2')] },
            ),
          );
        },
      },
    );
    const ids: string[] = [];
    for await (const one of files.all('7')) {
      ids.push(one.ok ? one.value.id : one.error.code);
    }
    expect(ids).toEqual(['1', '2']);
    expect(asked).toEqual([undefined, 'next']);
    expect(names).toEqual([
      'invoice.attachments.list',
      'invoice.attachments.list',
    ]);
  });

  test('must have a name, a type and bytes', async () => {
    expect(
      errorOf(
        await add({}, { name: '../a.pdf', contentType: 'pdf', content: '' }),
      ),
    ).toEqual([
      'validation_failed',
      'file.name',
      'file.contentType',
      'file.content',
    ]);
    expect(errorOf(await add({}, { content: 'not base64!' }))).toEqual([
      'validation_failed',
      'file.content',
    ]);
  });

  test('are refused outside a limit, and taken at it', async () => {
    const limits = {
      maxBytes: 4,
      maxNameLength: 11,
      notInName: ['+'],
      contentTypes: ['application/pdf'],
    };
    expect(errorOf(await add(limits))).toBe('ok');
    const wrong = {
      name: 'a+receipt.pdf',
      contentType: 'text/plain',
      content: Buffer.from('%PDF-').toString('base64'),
    };
    expect(errorOf(await add(limits, wrong))).toEqual([
      'unsupported',
      'file.name',
      'file.name',
      'file.contentType',
      'file.content',
    ]);
  });

  test('can be large', async () => {
    const content = Buffer.alloc(20_000_000, 7).toString('base64');
    expect(errorOf(await add({ maxBytes: 20_000_000 }, { content }))).toBe(
      'ok',
    );
  });
});
