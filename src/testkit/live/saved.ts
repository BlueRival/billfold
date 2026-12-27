// Keeps the saved credentials of a test company in a file. A vendor may replace the refresh
// token on each refresh, so the file is written again after each one.

import { readFile, rename, writeFile } from 'node:fs/promises';
import type { UpdateCredentials } from '../../contract/update-credentials';
import { SavedCredentials } from '../../model/options';

export async function readSaved(path: string): Promise<SavedCredentials> {
  return SavedCredentials.parse((await readFile(path, 'utf8')).trim());
}

/** Writes the file whole or not at all, so a failed write never loses the refresh token. */
export async function writeSaved(
  path: string,
  saved: SavedCredentials,
): Promise<void> {
  const next = `${path}.next`;
  await writeFile(next, `${saved}\n`, { mode: 0o600 });
  await rename(next, path);
}

/**
 * Changes the file one change after the other. It reads the file each time, because another
 * connection to the same company can have written it.
 */
export function updateFile(path: string): UpdateCredentials {
  let last: Promise<void> = Promise.resolve();
  return async refresh => {
    const work = last.then(async () => {
      const saved = await refresh(await readSaved(path));
      await writeSaved(path, saved);
      return saved;
    });
    // A change that failed does not stop the next one.
    last = Promise.allSettled([work]).then(() => undefined);
    return await work;
  };
}
