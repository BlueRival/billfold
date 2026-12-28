import { z } from 'zod';
import type { ConnectorAuth, Grant } from '../contract/auth';
import type { Connector } from '../contract/connector';
import type { UpdateCredentials } from '../contract/update-credentials';
import { Credentials, SessionPayload, Tenant } from '../model/credentials';
import { createError } from '../model/errors';
import { Access, SignInSession, StartedSignIn } from '../model/options';
import type {
  Company,
  FinishedSignIn,
  Options,
  SavedCredentials,
} from '../model/options';
import { Instant } from '../model/primitives';
import type { ConnectorId } from '../model/primitives';
import { err, ok } from '../model/result';
import type { Result } from '../model/result';
import { BillfoldUsageError } from '../model/usage-error';
import { createAuthContext } from './auth-context';
import { packCredentials, unpackCredentials } from './credentials';
import { guard } from './guard';
import { createKeeper } from './keeper';
import { createGrantId, createVerifier, sha256 } from './secrets';
import { resolveServices } from './services';
import type { ServiceOptions, Services } from './services';
import { configure } from './setup';
import { pack, unpack } from './text';
import { validate, validateAnswer } from './validate';

const SESSION_MS = 3_600_000;

interface SignInArguments extends ServiceOptions {
  readonly connector: Connector;
  readonly options: Options;
}

const StartInput = z.object({
  access: Access,
  redirectUri: z.url(),
  state: z.string(),
});

export interface StartSignInArguments
  extends SignInArguments, Readonly<z.infer<typeof StartInput>> {}

const AppInput = z.object({ access: Access });

export interface SignInAsAppArguments
  extends SignInArguments, Readonly<z.infer<typeof AppInput>> {}

export interface FinishSignInArguments extends SignInArguments {
  /** What `startSignIn` gave. */
  readonly session: SignInSession;
  /** The query of the address that the user came back to. */
  readonly callbackParams: Readonly<Record<string, string>>;
}

export interface RevokeSignInArguments extends SignInArguments {
  readonly credentials: SavedCredentials;
}

export interface RefreshSignInArguments extends SignInArguments {
  /** Saves new credentials, under a lock. The same function that `connect` takes. */
  readonly updateCredentials: UpdateCredentials;
}

const FinishInput = z.object({
  callbackParams: z.record(z.string(), z.string()),
});

const GrantSchema = z.strictObject({
  credentials: Credentials,
  tenants: z.array(Tenant).readonly(),
});

type Work<T> = (
  auth: ConnectorAuth,
  services: Services,
) => Result<T> | Promise<Result<T>>;

/** Gets the connector ready and does the work with it. */
async function withConnector<T>(
  args: SignInArguments,
  work: Work<T>,
): Promise<Result<T>> {
  const services = resolveServices(args);
  return await guard(services.logger, async () => {
    const configured = configure(args.connector, args.options);
    return configured.ok
      ? await work(configured.value.auth, services)
      : configured;
  });
}

/** Gives the address to send the user to, and the session to keep until the user is back. */
export async function startSignIn(
  args: StartSignInArguments,
): Promise<Result<StartedSignIn>> {
  return await withConnector(args, (auth, { clock }) => {
    const input = validate(StartInput, args);
    if (!input.ok) {
      return input;
    }
    const { id, pkce } = args.connector.manifest;
    const { access, redirectUri } = input.value;
    const pkceVerifier = createVerifier();
    const expiresAt = new Date(clock.now() + SESSION_MS).toISOString();
    const session: SessionPayload = {
      layout: 1,
      connectorId: id,
      access,
      redirectUri,
      expiresAt: Instant.parse(expiresAt),
      ...(pkce ? { pkceVerifier } : {}),
    };
    const url = auth.signInUrl({
      ...input.value,
      ...(pkce ? { pkceChallenge: sha256(pkceVerifier) } : {}),
    });
    return ok(StartedSignIn.parse({ url, session: pack(session) }));
  });
}

function readSession(
  text: string,
  connectorId: ConnectorId,
  now: number,
): Result<SessionPayload> {
  const session = unpack(text, SessionPayload);
  if (
    session?.connectorId === connectorId &&
    Date.parse(session.expiresAt) > now
  ) {
    return ok(session);
  }
  const message =
    'The session is over, or another connector made it. Start the sign-in again.';
  return err(
    createError('validation_failed', {
      issues: [{ path: 'session', message }],
    }),
  );
}

function toCompany({ tenantId, name }: Tenant): Company {
  return { companyId: tenantId, ...(name === undefined ? {} : { name }) };
}

function toFinished(
  { credentials, tenants }: Grant,
  { connectorId, access }: Pick<SessionPayload, 'connectorId' | 'access'>,
): Result<FinishedSignIn> {
  if (tenants.length === 0) {
    return err(createError('not_found'));
  }
  const saved = packCredentials({
    layout: 1,
    connectorId,
    grantId: createGrantId(),
    access,
    credentials,
    tenants,
  });
  return ok({
    credentials: saved,
    companies: tenants.map(one => toCompany(one)),
  });
}

/** Checks what the connector gave, and makes of it what the host saves. */
function readGrant(
  grant: Result<Grant>,
  logger: Services['logger'],
  asked: Pick<SessionPayload, 'connectorId' | 'access'>,
): Result<FinishedSignIn> {
  if (!grant.ok) {
    return grant;
  }
  const told = { logger, operation: 'sign_in' };
  const checked = validateAnswer(GrantSchema, grant.value, told);
  return checked.ok ? toFinished(checked.value, asked) : checked;
}

/** The context of one sign-in request, which nothing can abort. */
function contextOf(services: Services, { classify }: ConnectorAuth) {
  return createAuthContext(services, {
    signal: new AbortController().signal,
    classify,
  });
}

/** Turns what the user came back with into credentials to save. */
export async function finishSignIn(
  args: FinishSignInArguments,
): Promise<Result<FinishedSignIn>> {
  return await withConnector(args, async (auth, services) => {
    const input = validate(FinishInput, args);
    if (!input.ok) {
      return input;
    }
    const { id } = args.connector.manifest;
    const session = readSession(args.session, id, services.clock.now());
    if (!session.ok) {
      return session;
    }
    const { redirectUri, pkceVerifier } = session.value;
    const ctx = contextOf(services, auth);
    const grant = await auth.exchange(ctx, {
      ...input.value,
      redirectUri,
      ...(pkceVerifier === undefined ? {} : { pkceVerifier }),
    });
    return readGrant(grant, services.logger, session.value);
  });
}

/**
 * Signs the app in with its own keys, with no user in a browser. `unsupported` when the
 * accounting system needs a user, which `manifest.appSignIn` says beforehand.
 */
export async function signInAsApp(
  args: SignInAsAppArguments,
): Promise<Result<FinishedSignIn>> {
  return await withConnector(args, async (auth, services) => {
    const input = validate(AppInput, args);
    if (!input.ok) {
      return input;
    }
    const { access } = input.value;
    const { id: connectorId } = args.connector.manifest;
    const ctx = contextOf(services, auth);
    return auth.signInAsApp === undefined
      ? err(createError('unsupported'))
      : readGrant(await auth.signInAsApp(ctx, { access }), services.logger, {
          connectorId,
          access,
        });
  });
}

/** Ends the sign-in at the vendor. `unsupported` when the vendor has no way to do that. */
export async function revokeSignIn(
  args: RevokeSignInArguments,
): Promise<Result<void>> {
  return await withConnector(args, async (auth, services) => {
    const payload = unpackCredentials(
      args.credentials,
      args.connector.manifest.id,
    );
    if (!payload.ok) {
      return payload;
    }
    const ctx = contextOf(services, auth);
    return auth.revoke === undefined
      ? err(createError('unsupported'))
      : await auth.revoke(ctx, payload.value.credentials);
  });
}

/**
 * Refreshes a saved sign-in when its access token is nearly over, without opening a company. It
 * keeps a sign-in alive that nobody uses. `auth_required` means that the user has to sign in again.
 */
export async function refreshSignIn(
  args: RefreshSignInArguments,
): Promise<Result<void>> {
  const { connector, updateCredentials } = args;
  if (!z.instanceof(Function).safeParse(updateCredentials).success) {
    throw new BillfoldUsageError(
      '"updateCredentials" of refreshSignIn is not a function.',
    );
  }
  return await withConnector(args, async (auth, services) => {
    const { id: connectorId } = connector.manifest;
    const parts = { connectorId, updateCredentials, auth, services };
    const keeper = createKeeper(undefined, parts);
    const answer = await keeper.current(new AbortController().signal);
    return answer.ok ? ok(undefined) : answer;
  });
}
