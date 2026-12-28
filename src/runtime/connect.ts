import { z } from 'zod';
import type { ConfiguredConnector, Connector } from '../contract/connector';
import type { Limiter } from '../contract/limiter';
import type { UpdateCredentials } from '../contract/update-credentials';
import type { CredentialsPayload, Tenant } from '../model/credentials';
import { createError } from '../model/errors';
import { LimitRule } from '../model/options';
import type { Options, SavedCredentials } from '../model/options';
import { err, ok } from '../model/result';
import type { Result } from '../model/result';
import { BillfoldUsageError } from '../model/usage-error';
import { openCaller } from './call';
import { createConnection } from './connection';
import type { Connection } from './connection';
import { unpackCredentials } from './credentials';
import { guard } from './guard';
import { createKeeper } from './keeper';
import { createMemoryLimiter } from './limiter';
import { nameApp } from './limits';
import { resolveServices } from './services';
import type { ServiceOptions, Services } from './services';
import { configure } from './setup';

export interface ConnectArguments extends ServiceOptions {
  readonly connector: Connector;
  /** What this connector needs, by the `key` of each of its `configFields`. */
  readonly options: Options;
  /** What `finishSignIn` gave, or what `updateCredentials` saved after that. */
  readonly credentials: SavedCredentials;
  /** The id of one of the companies that `finishSignIn` gave. */
  readonly companyId: string;
  /** Saves new credentials, under a lock. */
  readonly updateCredentials: UpdateCredentials;
  /** In place of the limits that the connector knows, for example for a larger plan. */
  readonly limits?: readonly LimitRule[];
  /** Pass the same one to each handle that shares an account or an app. */
  readonly limiter?: Limiter;
  /** How long a request may take, in milliseconds, when its connector sets no time for it. 30 s by default. */
  readonly timeoutMs?: number;
}

const CheckedHere = z.object({
  updateCredentials: z.instanceof(Function),
  limits: z.array(LimitRule).exactOptional(),
  timeoutMs: z.int().positive().exactOptional(),
});

function checkUse(args: ConnectArguments): void {
  const [issue] = CheckedHere.safeParse(args).error?.issues ?? [];
  if (issue !== undefined) {
    throw new BillfoldUsageError(
      `"${issue.path.join('.')}" of connect is wrong: ${issue.message}`,
    );
  }
}

interface Ready {
  readonly configured: ConfiguredConnector;
  readonly payload: CredentialsPayload;
  readonly tenant: Tenant;
}

/** Gets the connector ready, and finds the company in what the credentials reach. */
function prepare({
  connector,
  options,
  credentials,
  companyId,
}: ConnectArguments): Result<Ready> {
  const configured = configure(connector, options);
  if (!configured.ok) {
    return configured;
  }
  const payload = unpackCredentials(credentials, connector.manifest.id);
  if (!payload.ok) {
    return payload;
  }
  const { tenants } = payload.value;
  const tenant = tenants.find(one => one.tenantId === companyId);
  return tenant === undefined
    ? err(createError('not_found'))
    : ok({ configured: configured.value, payload: payload.value, tenant });
}

async function open(
  args: ConnectArguments,
  services: Services,
): Promise<Result<Connection>> {
  const ready = prepare(args);
  if (!ready.ok) {
    return ready;
  }
  const { configured, payload, tenant } = ready.value;
  const { connectorId, grantId: grant } = payload;
  const { companyId, updateCredentials, limits, timeoutMs } = args;
  const { auth } = configured;
  const parts = { connectorId, updateCredentials, auth, services };
  const app = nameApp(args.options);
  const caller = await openCaller({
    connectorId,
    configured,
    keeper: createKeeper(payload, parts),
    tenant,
    owner: { connectorId, tenant: companyId, grant, app },
    ...(limits === undefined ? {} : { rules: limits }),
    timeoutMs,
    limiter: args.limiter ?? createMemoryLimiter(services.clock),
    services,
  });
  return caller.ok ? ok(createConnection(caller.value)) : caller;
}

/** Opens a handle to the books of one company. Keep the handle, and use it again. */
export async function connect(
  args: ConnectArguments,
): Promise<Result<Connection>> {
  checkUse(args);
  const services = resolveServices(args);
  return await guard(services.logger, async () => await open(args, services));
}
