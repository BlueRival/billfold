import type { ObjectType } from '../model/operations';
import type { TenantId } from '../model/primitives';
import type { Result } from '../model/result';
import type { WebhookSecret } from '../model/webhooks';
import type { CallContext } from './context';

/** A webhook as it arrived. */
export interface WebhookRequest {
  /** By name in small letters. */
  readonly headers: Readonly<Record<string, string>>;
  readonly query: Readonly<Record<string, string>>;
  readonly body: string;
  /** Whether a signature is the HMAC-SHA256, in base64, of the body exactly as it was sent. */
  isSigned(signature: string | undefined, secret: string): boolean;
  /** The same for a vendor that signs a text made from the body, and not the body itself. */
  isTextSigned(
    text: string,
    signature: string | undefined,
    secret: string,
  ): boolean;
}

/** What a webhook says. */
export interface WebhookContent {
  /** One entry for each notice. Core puts those of one company together. */
  readonly changes: readonly {
    readonly tenantId: TenantId;
    /** Every type the changed record can be, where the vendor does not say which. */
    readonly types: readonly ObjectType[];
  }[];
  /** What the vendor wants to get back in the body, for example a text it sent to test the address. */
  readonly answer?: string;
}

/** How a connector reads the webhooks of its vendor. It sends nothing. */
export interface WebhookReader {
  /** `permission_denied` says that the vendor did not send it: the signature is not right. */
  read(request: WebhookRequest, secret: string): Result<WebhookContent>;
  /**
   * The code in a request that asks whether the address is the host's, or nothing for any other
   * request. Core asks this first, since the host has no secret yet.
   */
  confirmOf?(request: WebhookRequest): WebhookCode | undefined;
}

/** A code that the vendor sent to an address. */
export interface WebhookCode {
  readonly tenantId: TenantId;
  /** A text of the connector's own, which `WebhookSetup.confirm` gets back. */
  readonly code: string;
}

/** How a connector turns the webhooks of a company on and off, where its vendor has an API for it. */
export interface WebhookSetup {
  /**
   * Asks for webhooks of these types. When some are there already, it asks for the others, and has
   * the vendor send the code again for each that was not confirmed.
   */
  turnOn(
    ctx: CallContext,
    input: { readonly address: string; readonly types: readonly ObjectType[] },
  ): Promise<Result<void>>;
  /** Sends the vendor its code back. `validation_failed` names `code` when it is not one. */
  confirm(ctx: CallContext, code: string): Promise<Result<WebhookSecret>>;
  /** Stops every webhook of the company to this address. */
  turnOff(ctx: CallContext, address: string): Promise<Result<void>>;
}
