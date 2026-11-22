import { createMiddleware } from 'hono/factory';
import { HttpError } from './lib/errors.ts';

export type Env = { Variables: { userId: string } };

const USER_ID = /^[a-z0-9_-]{1,32}$/;

/** Every request names its user in the `X-User-Id` header (authentication is done by the gateway in front). */
export const requireUser = createMiddleware<Env>(async (c, next) => {
  const userId = c.req.header('X-User-Id');
  if (!userId || !USER_ID.test(userId)) {
    throw new HttpError(401, 'unauthorized', 'X-User-Id header is required');
  }
  c.set('userId', userId);
  await next();
});
