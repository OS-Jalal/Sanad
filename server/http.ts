/** What the routes share. */
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { User } from './store.ts';

export type Env = { Variables: { user: User; session: string } };
export const fail = (status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502, code: string) => new HTTPException(status, { res: Response.json({ error: code }, { status }) });
export async function body<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw fail(400, 'bad_request');
  return parsed.data;
}
export const Name = z.string().trim().min(1).max(60);
export const NewPassword = z.string().min(10).max(200);
