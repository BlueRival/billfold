import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import type { Connector } from '../../contract/connector';
import type { FinishedSignIn, Options } from '../../model/options';
import type { Result } from '../../model/result';
import type { ServiceOptions } from '../../runtime/services';
import { finishSignIn, startSignIn } from '../../runtime/sign-in';
import { writeSaved } from './saved';

export interface LiveSignInSetup extends ServiceOptions {
  readonly connector: Connector;
  readonly options: Options;
  /** An address that is registered with your app at the vendor. Nothing has to answer there. */
  readonly redirectUri: string;
  /** The file to write the credentials to. */
  readonly credentialsFile: string;
  /**
   * Has a person sign in at the address, and gives the address that their browser ended on. Left
   * out, it asks in the terminal.
   */
  readonly ask?: (url: string) => Promise<string>;
}

async function askInTerminal(url: string): Promise<string> {
  const terminal = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return await terminal.question(
      `Open this address and sign in to the test company:\n${url}\n\nThen paste the address that the browser ended on:\n`,
    );
  } finally {
    terminal.close();
  }
}

function orThrow<T>(answer: Result<T>): T {
  if (!answer.ok) {
    throw new Error(`The sign-in failed: ${answer.error.code}.`);
  }
  return answer.value;
}

/**
 * Signs in to a test company once, writes the credentials for `openLive` to a file, and gives the
 * companies of the sign-in, each with the id that `openLive` takes.
 */
export async function signInLive({
  redirectUri,
  credentialsFile,
  ask = askInTerminal,
  ...rest
}: LiveSignInSetup): Promise<FinishedSignIn['companies']> {
  const { url, session } = orThrow(
    await startSignIn({
      ...rest,
      access: 'read_write',
      redirectUri,
      state: randomUUID(),
    }),
  );
  const { searchParams } = new URL((await ask(url)).trim());
  const { credentials, companies } = orThrow(
    await finishSignIn({
      ...rest,
      session,
      callbackParams: Object.fromEntries(searchParams),
    }),
  );
  await writeSaved(credentialsFile, credentials);
  return companies;
}
