// Session = a signed, httpOnly, SameSite=Lax cookie `sid` holding the businessId (AD-7, AD-8). The businessId comes
// only from here, never from a request body. E06 adds the sandbox TTL and the demo clone on first visit.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

const sign = (secret: string, bid: string) => createHmac('sha256', secret).update(bid).digest('base64url');

export function setSession(res: Response, secret: string, businessId: string, secure: boolean) {
  res.cookie('sid', `${businessId}.${sign(secret, businessId)}`, { httpOnly: true, sameSite: 'lax', secure, path: '/' });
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
