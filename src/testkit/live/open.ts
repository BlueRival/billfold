import type { Connector } from '../../contract/connector';
import type { LogFields, Logger } from '../../contract/logger';
import type { Options } from '../../model/options';
import { connect } from '../../runtime/connect';
import type { Connection } from '../../runtime/connection';
import type { ServiceOptions } from '../../runtime/services';
import { recordingFetch } from './record';
import { readSaved, updateFile } from './saved';

export interface LiveSetup extends ServiceOptions {
  readonly connector: Connector;
  readonly options: Options;
  /** The id of a test company. Never a real one: the client suite writes into it. */
  readonly companyId: string;
  /** The file that `signInLive` wrote. Each refresh writes it again. */
  readonly credentialsFile: string;
  /** Adds each request and its answer to a file. Left out, nothing is recorded. */
  readonly record?:
    | {
        readonly path: string;
        readonly signInUrls: readonly string[];
      }
    | undefined;
}

// Core logs operations, outcomes and field paths, never a vendor's text. Requests that were
// answered are left out, because there are many.
const print = (event: string, fields: LogFields): void => {
  if (event !== 'request_answered') {
    console.error(event, fields);
  }
};
const PRINTER: Logger = {
  debug: print,
  info: print,
  warn: print,
  error: print,
};

/** Opens a real test company, for `runClientSuite` and for live tests of your own. */
export async function openLive({
  credentialsFile,
  record,
  ...rest
}: LiveSetup): Promise<Connection> {
  const connection = await connect({
    logger: PRINTER,
    ...rest,
    ...(record === undefined
      ? {}
      : { fetch: recordingFetch({ ...rest, ...record }) }),
    credentials: await readSaved(credentialsFile),
    updateCredentials: updateFile(credentialsFile),
  });
  if (!connection.ok) {
    throw new Error(`The company cannot be opened: ${connection.error.code}.`);
  }
  return connection.value;
}
