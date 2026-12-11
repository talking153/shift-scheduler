// Setup contracts (E02): request bodies, API error codes and the blank business a manager starts from.
// Request bodies never carry ids or a businessId: the server issues ids and takes the business from the session (AD-8).
import { z } from 'zod';
import { Business, Employee, Localized, ShiftTemplate } from './schemas';
import { ruleSetIlV1 } from './rules';

/** AD-13: `{ error: { code, params } }`; the client maps `code` to the i18n key `errors.<code>`. */
export const API_ERROR_CODES = [
  'NO_SESSION', 'INVALID_BODY', 'NOT_FOUND', 'UNKNOWN_ROLE', 'ROLE_IN_USE', 'ROLE_IS_LEAD', 'MINOR_RULE_LOCKED', 'UNKNOWN_RULE', 'LINK_INVALID', 'LINK_CLOSED', 'BAD_WEEK', 'EMPTY_WEEK', 'NO_CHANGES', 'SETUP_INCOMPLETE', 'RATE_LIMITED', 'VIOLATES_RULES', 'NEEDS_OVERRIDE', 'INTERNAL',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const BusinessPatch = z.object({
  name: Business.shape.name,
  location: Business.shape.location,
  operatesOnWeeklyRestDay: z.boolean(),
  leadRole: z.string().min(1),
}).partial().strict();
export const NewBusiness = z.object({ name: Business.shape.name.optional() }).strict();
export const RoleBody = z.object({ label: Localized }).strict();
export const RuleToggle = z.object({ enabled: z.boolean() }).strict();

/** Employee / template bodies are the stored shape without the id (the server issues it, overriding any sent). */
export function parseEmployee(body: unknown, id: string) { return Employee.safeParse({ ...(body as object), id }); }
export function parseTemplate(body: unknown, id: string) { return ShiftTemplate.safeParse({ ...(body as object), id }); }

/** A blank café: defaults the manager can change (Asia/Jerusalem, il-v1, solar values as in the demo café). */
export function blankBusiness(id: string, name: string): Business {
  return {
    id, name, tz: 'Asia/Jerusalem',
    location: { name: 'Tel Aviv', lat: 32.08088, lon: 34.78057 },
    solar: { sunsetZenithDeg: 90.833, nightfallDepressionDeg: 8.5 },
    operatesOnWeeklyRestDay: false,
    ruleSetId: ruleSetIlV1.id,
    roles: [{ id: 'lead', label: { he: 'אחראי/ת משמרת', en: 'Shift lead' } }],
    leadRole: 'lead',
    settings: { onePerDay: true, weekendFromFriMin: 14 * 60 },
  };
}
