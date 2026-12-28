import { expect, test } from 'vitest';
import { toMultipart } from '../../../src/runtime/multipart';

const PARTS = [
  { name: 'meta', contentType: 'application/json', value: { text: '{"a":1}' } },
  {
    name: 'file',
    fileName: 'a "b"\r\n.pdf',
    contentType: 'application/pdf',
    value: { base64: Buffer.from([0, 255, 13, 10]).toString('base64') },
  },
] as const;

test('a form holds each part, with the bytes of a file as they are', () => {
  const { type, body } = toMultipart(PARTS);
  const boundary = type.replace('multipart/form-data; boundary=', '');
  expect(Buffer.from(body).toString('latin1')).toBe(
    [
      `--${boundary}`,
      'Content-Disposition: form-data; name="meta"',
      'Content-Type: application/json',
      '',
      '{"a":1}',
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="a %22b%22%0D%0A.pdf"',
      'Content-Type: application/pdf',
      '',
      '\u0000\u00ff\r\n',
      `--${boundary}--`,
      '',
    ].join('\r\n'),
  );
});

test('the same parts give the same body, and other parts another boundary', () => {
  expect(toMultipart(PARTS).type).toBe(toMultipart(PARTS).type);
  expect(toMultipart(PARTS.slice(0, 1)).type).not.toBe(toMultipart(PARTS).type);
});
