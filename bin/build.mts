// Builds the package that is published. It removes dist first. A file left in dist from an
// earlier build would otherwise be published with the new ones.

import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');

const dist = join(root, 'dist');
if (existsSync(dist)) {
  // A link in its place could lead anywhere, so only the folder itself is removed.
  if (realpathSync(dist) !== dist) {
    throw new Error(`Refusing to remove ${dist}: it is a link.`);
  }
  rmSync(dist, { recursive: true, force: true });
}

const built = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.build.json'], {
  cwd: root,
  stdio: 'inherit',
});
process.exitCode = built.status ?? 1;
