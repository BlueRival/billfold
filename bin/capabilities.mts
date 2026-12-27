// Writes the table in README.md of what each connector can do:
// `npm run docs:capabilities -- <folder of a connector package>...`, one built package for each
// column. Core knows no connector, so the caller names them. A connector with several versions of
// its vendor's API is shown with the newest.

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import { z } from 'zod';
import type { Connector } from '../src/contract/connector.ts';
import type { ConfigField, Options } from '../src/model/options.ts';
import type { capabilitiesOf } from '../src/runtime/capabilities.ts';
import { capabilityTable, withTable } from './capability-rules.mts';
import type { Column } from './capability-rules.mts';

const load = createRequire(import.meta.url);
const root = fileURLToPath(new URL('..', import.meta.url));

const Core = z.object({
  capabilitiesOf: z.custom<typeof capabilitiesOf>(
    value => typeof value === 'function',
  ),
});
const core = Core.parse(load(join(root, 'dist', 'connector.js')));

const Shape = z.looseObject({
  configure: z.custom(value => typeof value === 'function'),
});
/** What a connector package exports: its connector, by a name of its own. */
const Exports = z.record(
  z.string(),
  z.custom<Connector>(value => Shape.safeParse(value).success),
);

/** Options that a connector accepts. It sends nothing before it is connected. */
function optionsFor(fields: readonly ConfigField[]): Options {
  return Object.fromEntries(
    fields.map(({ key, choices }) => [key, choices?.[0]?.value ?? 'example']),
  );
}

function columnOf(folder: string): Column {
  const [connector] = Object.values(Exports.parse(load(resolve(folder))));
  if (connector === undefined) {
    throw new Error(`${folder} exports no connector. Build it first.`);
  }
  const configured = connector.configure(optionsFor(connector.configFields));
  if (!configured.ok) {
    throw new Error(`${folder}: ${configured.error.message}`);
  }
  return {
    name: connector.manifest.name,
    capabilities: core.capabilitiesOf(configured.value.adapters[0]),
  };
}

const folders = process.argv.slice(2);
if (folders.length === 0) {
  throw new Error('Name the folder of at least one built connector package.');
}
const readme = join(root, 'README.md');
const table = capabilityTable(folders.map(columnOf));
const text = withTable(readFileSync(readme, 'utf8'), table);
writeFileSync(
  readme,
  await format(text, { ...(await resolveConfig(readme)), parser: 'markdown' }),
);
