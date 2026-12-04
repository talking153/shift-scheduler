// The race (ADR-001 option 3, accepted; AD-3). The heuristic schedule is shown at once ("draft"); HiGHS then solves
// from scratch, and pickFinal chooses by objective with a fixed tie-break, never by finish order (INV-8).
// This module never imports highs: the exact solver is injected by the worker or the Node fallback (AD-15).
import { polish } from './polish';
import { solveHeuristic } from './solvers/heuristic';
import type { Instance } from './instance';
import type { Model } from './model';
import type { Assignment } from './validate';

export interface ExactResult {
  assignments: Assignment[]; objective: number; bound: number; status: string; nodes: number; timedOut: boolean;
}
export type ExactSolver = (model: Model, opts: { seed: number; nodeLimit: number; timeLimitSec: number }) => Promise<ExactResult>;

export type KeptReason = 'TIMEOUT' | 'NO_HIGHS_SOLUTION' | 'TIE' | 'HEURISTIC_BETTER' | 'HIGHS_ERROR';
export interface Change { shift: number; role: string; from: number | null; to: number | null }
export type RaceEvent =
  | { type: 'draft'; assignments: Assignment[]; objective: number }
  | { type: 'improved'; assignments: Assignment[]; objective: number; deltaPoints: number; changes: Change[] }
  | { type: 'kept'; reason: KeptReason; assignments: Assignment[]; objective: number };

export interface RaceOptions { seed?: number; iterations?: number; nodeLimit?: number; timeLimitSec?: number }
/** Defaults from ADR-001: 1M heuristic iterations, 50 B&B nodes, 300 s hang guard. */
export const RACE_DEFAULTS = { seed: 1, iterations: 1_000_000, nodeLimit: 50, timeLimitSec: 300 } as const;

/**
 * Fixed selection rule. HiGHS wins only if it did not stop on the hang guard, returned a schedule, and is strictly
 * better on the objective (integer points; tolerance 1e-6). A tie keeps the heuristic schedule already on screen.
 */
export function pickFinal(first: { objective: number }, h: { objective: number; assignments: unknown[]; timedOut: boolean }):
  { winner: 'heuristic' | 'highs'; reason: KeptReason | 'BETTER_OBJECTIVE' } {
  if (h.timedOut) return { winner: 'heuristic', reason: 'TIMEOUT' };
  if (!(h.assignments.length > 0)) return { winner: 'heuristic', reason: 'NO_HIGHS_SOLUTION' };
  if (h.objective < first.objective - 1e-6) return { winner: 'highs', reason: 'BETTER_OBJECTIVE' };
  return { winner: 'heuristic', reason: h.objective <= first.objective + 1e-6 ? 'TIE' : 'HEURISTIC_BETTER' };
}

/** What changed per (shift, role) slot, in a stable order: people removed (from) and added (to). */
export function diffAssignments(before: readonly Assignment[], after: readonly Assignment[]): Change[] {
  const key = (a: Assignment) => `${a.s}|${a.role}|${a.e}`;
  const was = new Set(before.map(key));
  const now = new Set(after.map(key));
  const out: Change[] = [];
  const slots = new Map<string, { s: number; role: string; gone: number[]; came: number[] }>();
  const slot = (a: Assignment) => { const k = `${a.s}|${a.role}`; if (!slots.has(k)) slots.set(k, { s: a.s, role: a.role, gone: [], came: [] }); return slots.get(k)!; };
  for (const a of before) if (!now.has(key(a))) slot(a).gone.push(a.e);
  for (const a of after) if (!was.has(key(a))) slot(a).came.push(a.e);
  const ordered = [...slots.values()].sort((a, b) => a.s - b.s || a.role.localeCompare(b.role));
  for (const x of ordered) {
    x.gone.sort((a, b) => a - b); x.came.sort((a, b) => a - b);
    for (let i = 0; i < Math.max(x.gone.length, x.came.length); i++) out.push({ shift: x.s, role: x.role, from: x.gone[i] ?? null, to: x.came[i] ?? null });
  }
  return out;
}

/**
 * Run the race. Emits `draft` as soon as the heuristic finishes (before the exact solver is even loaded), then exactly
 * one of `improved` or `kept`. Returns the final schedule. Deterministic for the same model and options.
 * Both legs are polished (AD-5) before they are compared, so every shown schedule has honest explanations.
 */
export async function runRace(inst: Instance, model: Model, exact: ExactSolver, emit: (e: RaceEvent) => void, options: RaceOptions = {}) {
  const o = { ...RACE_DEFAULTS, ...options };
  const first = polish(inst, model, solveHeuristic(model, { seed: o.seed, iterations: o.iterations }).assignments);
  emit({ type: 'draft', assignments: first.assignments, objective: first.objective });
  let h: ExactResult;
  try {
    h = await exact(model, { seed: o.seed, nodeLimit: o.nodeLimit, timeLimitSec: o.timeLimitSec });
    if (!h.timedOut && h.assignments.length) { const p = polish(inst, model, h.assignments); h = { ...h, assignments: p.assignments, objective: p.objective }; }
  } catch {
    const final = { assignments: first.assignments, objective: first.objective, winner: 'heuristic' as const, reason: 'HIGHS_ERROR' as const, bound: null };
    emit({ type: 'kept', reason: 'HIGHS_ERROR', assignments: first.assignments, objective: first.objective });
    return final;
  }
  const pick = pickFinal(first, h);
  if (pick.winner === 'highs') {
    emit({ type: 'improved', assignments: h.assignments, objective: h.objective, deltaPoints: first.objective - h.objective, changes: diffAssignments(first.assignments, h.assignments) });
    return { assignments: h.assignments, objective: h.objective, winner: pick.winner, reason: pick.reason, bound: h.timedOut ? null : h.bound };
  }
  emit({ type: 'kept', reason: pick.reason as KeptReason, assignments: first.assignments, objective: first.objective });
  return { assignments: first.assignments, objective: first.objective, winner: pick.winner, reason: pick.reason, bound: h.timedOut ? null : h.bound };
}

/** A short, stable fingerprint of a schedule (FNV-1a over the sorted assignments). Same value in Node and the browser. */
export function scheduleHash(assignments: readonly Assignment[]): string {
  const text = assignments.map((a) => `${a.e}|${a.s}|${a.role}`).sort().join(',');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
