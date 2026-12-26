import type { ObjectType } from '../model/operations';
import type { TenantId } from '../model/primitives';
import type { Result } from '../model/result';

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
}
