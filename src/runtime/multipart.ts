import { createHash } from 'node:crypto';
import type { HttpPart } from '../contract/http';

/** The bytes in a buffer of their own. A Buffer can be a part of a larger one. */
export const toBuffer = (bytes: Readonly<ArrayLike<number>>): ArrayBuffer =>
  new Uint8Array(bytes).buffer;

/** A name inside a header, the way browsers write one. */
const quoted = (name: string): string =>
  `"${name.replaceAll('"', '%22').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}"`;

function headOf({ name, fileName, contentType }: HttpPart): string {
  const file = fileName === undefined ? '' : `; filename=${quoted(fileName)}`;
  const type =
    contentType === undefined ? '' : `Content-Type: ${contentType}\r\n`;
  return `Content-Disposition: form-data; name=${quoted(name)}${file}\r\n${type}\r\n`;
}

const bytesOf = ({ value }: HttpPart): Buffer =>
  'text' in value
    ? Buffer.from(value.text, 'utf8')
    : Buffer.from(value.base64, 'base64');

/** The body of a form with files. The same parts always give the same body. */
export function toMultipart(parts: readonly HttpPart[]): {
  readonly type: string;
  readonly body: ArrayBuffer;
} {
  const written = parts.map(part =>
    Buffer.concat([Buffer.from(headOf(part), 'utf8'), bytesOf(part)]),
  );
  // A hash of the parts cannot be inside one of them, so it can stand between them.
  const hash = createHash('sha256');
  for (const one of written) {
    hash.update(one);
  }
  const boundary = `part-${hash.digest('hex')}`;
  const body = Buffer.concat([
    ...written.flatMap(one => [
      Buffer.from(`--${boundary}\r\n`, 'utf8'),
      one,
      Buffer.from('\r\n', 'utf8'),
    ]),
    Buffer.from(`--${boundary}--\r\n`, 'utf8'),
  ]);
  return {
    type: `multipart/form-data; boundary=${boundary}`,
    body: toBuffer(body),
  };
}
