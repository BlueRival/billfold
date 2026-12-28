import type { ConnectorAuth } from '../contract/auth';
import type { UpdateCredentials } from '../contract/update-credentials';
import { Credentials } from '../model/credentials';
import type { CredentialsPayload } from '../model/credentials';
import type { ConnectorId } from '../model/primitives';
import { createAuthContext } from './auth-context';
import { createCredentialKeeper } from './credentials';
import type { CredentialKeeper } from './credentials';
import type { Services } from './services';
import { validateAnswer } from './validate';

interface KeeperParts {
  readonly connectorId: ConnectorId;
  readonly updateCredentials: UpdateCredentials;
  readonly auth: ConnectorAuth;
  readonly services: Services;
}

/** Keeps the credentials of one sign-in, and has the connector refresh them. */
export function createKeeper(
  first: CredentialsPayload | undefined,
  { connectorId, updateCredentials, auth, services }: KeeperParts,
): CredentialKeeper {
  const { clock, logger } = services;
  return createCredentialKeeper(first, {
    connectorId,
    renew: async (old, signal) => {
      const answer = await auth.refresh(
        createAuthContext(services, { signal, classify: auth.classify }),
        old,
      );
      const told = { logger, operation: 'credentials.refresh' };
      return answer.ok
        ? validateAnswer(Credentials, answer.value, told)
        : answer;
    },
    updateCredentials,
    clock,
    logger,
  });
}
