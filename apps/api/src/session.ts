// Session = a signed, httpOnly, SameSite=Lax cookie `sid` holding the businessId (AD-7, AD-8). The businessId comes
// only from here, never from a request body. The cookie lives as long as a sandbox (24 h, E06); whether the business
// is still an active sandbox is checked on every request by the session middleware, not here.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { SANDBOX_TTL_MS } from './repo.ts';

const sign = (secret: string, bid: string) => createHmac('sha256', secret).update(bid).digest('base64url');

export function setSession(res: Response, secret: string, businessId: string, secure: boolean) {
  res.cookie('sid', `${businessId}.${sign(secret, businessId)}`, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: SANDBOX_TTL_MS });
}

export function readSession(req: Request, secret: string): string | null {
  const raw = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
  if (!raw) return null;
  const value = decodeURIComponent(raw);
  const dot = value.lastIndexOf('.');
  if (dot < 1) return null;
  const bid = value.slice(0, dot);
  const given = Buffer.from(value.slice(dot + 1));
  const want = Buffer.from(sign(secret, bid));
  return given.length === want.length && timingSafeEqual(given, want) ? bid : null;
}
