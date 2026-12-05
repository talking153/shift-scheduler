// Reason codes (AD-5, INV-7): the engine returns codes with parameters, never text. The UI renders them via i18n.
// Legal codes carry the rule id they enforce, so every legal reason maps to a cited rule (MASTER 8a).

/** Why a person can't take a shift (static or given the rest of the schedule). */
export const BLOCK_CODES = [
  'UNAVAILABLE', 'NO_ROLE', 'HOURS_CAP', 'DAY_MAX', 'EVE_OF_REST_MAX', 'REST_DAY_NO_PERMIT',
  'MINOR_DAY_MAX', 'MINOR_NIGHT', 'MINOR_WEEKLY_REST', 'MINOR_DAY_BEFORE_REST',
  'ALREADY_ON_SHIFT', 'SAME_DAY', 'REST_LT_MIN', 'WEEKLY_REST', 'NOT_CHOSEN',
] as const;
/** Why this person is on this shift. */
export const ASSIGNMENT_REASON_CODES = ['HAS_ROLE', 'AVAILABLE', 'RULES_OK', 'PREFERRED', 'ASSIGNED_DESPITE_AVOID', 'LOCKED'] as const;
/** What would fill an unfilled slot. */
export const FIX_CODES = ['ASK_TO_FREE_SHIFT', 'RAISE_HOURS_CAP', 'MOVE_AND_COVER', 'ADD_ROLE', 'ADD_STAFF'] as const;
export const UNFILLED_SUMMARY_CODES = ['ONLY_K_OF_N_AVAILABLE'] as const;
/** OKR-3 fairness explanation per employee and metric (story 1.8): share reduced when availability limited it. */
export const FAIRNESS_CODES = ['FAIR_SHARE', 'FAIR_SHARE_REDUCED_BY_AVAILABILITY'] as const;
/** Independent validator findings. */
export const VIOLATION_CODES = [
  'BAD_REF', 'ROLE', 'UNAVAILABLE', 'OVERFILL', 'DOUBLE_BOOKED', 'SAME_DAY', 'OVERLAP', 'REST',
  'DAY_MAX', 'EVE_OF_REST_MAX', 'HOURS_CAP', 'MINOR_DAY_MAX', 'MINOR_WEEK_MAX', 'MINOR_DAY_BEFORE_REST',
  'WEEKLY_REST', 'REST_DAY_NO_PERMIT', 'MINOR_NIGHT', 'MINOR_WEEKLY_REST',
] as const;

export type BlockCode = (typeof BLOCK_CODES)[number];
export type AssignmentReasonCode = (typeof ASSIGNMENT_REASON_CODES)[number];
export type FixCode = (typeof FIX_CODES)[number];
export type ViolationCode = (typeof VIOLATION_CODES)[number];

/**
 * Codes that state a legal limit, with the rule ids that can produce them. A code's instance names exactly one
 * of these in its `rule` param (e.g. MINOR_NIGHT -> Y4, Y5 or Y12 by age and the compulsory-education flag).
 * Codes not listed here are business or availability facts, not law.
 */
export const LEGAL_CODE_RULES: Readonly<Record<string, readonly string[]>> = {
  DAY_MAX: ['A6', 'Y2'],
  EVE_OF_REST_MAX: ['A4'],
  HOURS_CAP: ['A9', 'A7', 'A11', 'Y2'],
  REST_DAY_NO_PERMIT: ['A2P'],
  MINOR_DAY_MAX: ['Y2'],
  MINOR_WEEK_MAX: ['Y2'],
  MINOR_NIGHT: ['Y4', 'Y5', 'Y12'],
  MINOR_WEEKLY_REST: ['Y7', 'Y11'],
  MINOR_DAY_BEFORE_REST: ['Y3'],
  REST: ['A1', 'Y10'],
  REST_LT_MIN: ['A1', 'Y10'],
  WEEKLY_REST: ['A2', 'Y7'],
};
