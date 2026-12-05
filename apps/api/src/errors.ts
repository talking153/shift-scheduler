// AD-13: one error envelope, `{ error: { code, params } }`. Codes come from packages/shared; the client renders
// them through i18n (`errors.<code>`). No stack traces and no stored values in responses.
import type { ErrorRequestHandler } from 'express';
import type { ZodType } from 'zod';
import type { ApiErrorCode } from '@shift-scheduler/shared';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly params: Record<string, unknown>;
  // No parameter properties: Node's strip-only TypeScript mode (the production start) does not support them.
  constructor(status: number, code: ApiErrorCode, params: Record<string, unknown> = {}) { super(code); this.status = status; this.code = code; this.params = params; }
}

export const issuesOf = (error: { issues: { path: PropertyKey[]; message: string }[] }) =>
  error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message }));

export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new ApiError(400, 'INVALID_BODY', { issues: issuesOf(r.error) });
  return r.data;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) { res.status(err.status).json({ error: { code: err.code, params: err.params } }); return; }
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') { res.status(400).json({ error: { code: 'INVALID_BODY', params: {} } }); return; }
  console.error(JSON.stringify({ level: 'error', msg: String(err?.message ?? err).slice(0, 200) })); // no PII values in logs
  res.status(500).json({ error: { code: 'INTERNAL', params: {} } });
};
