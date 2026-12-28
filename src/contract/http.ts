import type { z } from 'zod';
import type { ErrorCode, RejectionReason } from '../model/errors';
import type { Result } from '../model/result';

/** Any value that JSON can hold. The one type here that refers to itself. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

type Texts = Readonly<Record<string, string>>;

export type HttpBody =
  | { readonly kind: 'json'; readonly value: JsonValue }
  | { readonly kind: 'form'; readonly value: Texts }
  | {
      readonly kind: 'text';
      readonly value: string;
      readonly contentType: string;
    }
  | {
      /** The bytes of a file. */
      readonly kind: 'bytes';
      readonly base64: string;
      readonly contentType: string;
    }
  | { readonly kind: 'multipart'; readonly parts: readonly HttpPart[] };

/** One part of a `multipart/form-data` body. */
export interface HttpPart {
  readonly name: string;
  readonly fileName?: string;
  readonly contentType?: string;
  readonly value:
    | { readonly text: string }
    | {
        /** The bytes are sent as they are, not in base64. */
        readonly base64: string;
      };
}

export type HttpAuth =
  | 'bearer'
  | 'none'
  | {
      /** The access token, after another word than Bearer. */
      readonly kind: 'token';
      readonly scheme: string;
    }
  | {
      readonly kind: 'basic';
      readonly user: string;
      readonly password: string;
    };

export interface HttpRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly url: string;
  readonly headers?: Texts;
  readonly query?: Texts;
  readonly body?: HttpBody;
  /** What the request is for, for example `invoice.list`. */
  readonly operation: string;
  /** True for a read, and for a write that the vendor does only once however often it is sent. */
  readonly retrySafe: boolean;
  /** `bearer` when it is left out. */
  readonly auth?: HttpAuth;
  /** True when the answer is a file: a response then has `bodyBase64`. */
  readonly wantsBytes?: true;
  /** For one try, the wait for the limiter included. 30 seconds when it is left out. */
  readonly timeoutMs?: number;
}

export interface HttpResponse {
  readonly status: number;
  /** By their names in lower case. */
  readonly headers: Texts;
  readonly bodyText: string;
  /** The bytes of the body in base64, for a request with `wantsBytes`. */
  readonly bodyBase64?: string;
}

/** What a response means, as the connector reads it. */
export type Classification =
  | { readonly kind: 'ok' }
  | {
      readonly kind: 'retry';
      readonly afterMs?: number;
      readonly reason: ErrorCode;
    }
  /** The vendor has ended this version of its API. */
  | { readonly kind: 'version_gone' }
  | {
      readonly kind: 'error';
      readonly code: ErrorCode;
      readonly reason?: RejectionReason;
      /** Paths in the unified type, never the vendor's names. */
      readonly paths?: readonly string[];
      readonly retryAfterMs?: number;
      /** For the log. It never reaches the host. */
      readonly vendorCode?: string;
    };

export type Classifier = (response: HttpResponse) => Classification;

/**
 * Each method takes a classifier for this request only. Without one, the response is read by the
 * classifier of the context: the adapter's in a call, the connector's sign-in classifier in sign-in.
 */
export interface HttpClient {
  /** Sends the request and reads the body of a good response as JSON, through the schema. */
  json<T>(
    request: HttpRequest,
    schema: z.ZodType<T>,
    classify?: Classifier,
  ): Promise<Result<{ readonly value: T; readonly response: HttpResponse }>>;
  /** Sends the request and hands on a good response as it is. */
  text(
    request: HttpRequest,
    classify?: Classifier,
  ): Promise<Result<HttpResponse>>;
}
