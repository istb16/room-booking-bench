import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** An error that becomes a JSON error response: `{ "error": { "code", "message" } }`. */
export class HttpError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: string;

  constructor(status: ContentfulStatusCode, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
