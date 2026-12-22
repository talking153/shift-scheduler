// Pure, deterministic engine (AD-2). This entry must never import `highs`: HiGHS is reachable only through
// the './highs' entry, which only the solver worker and the Node fallback import (AD-15).
export const ENGINE_API_VERSION = 1;
export { toInstance, rulesFrom, nightRuleFor } from './instance';
export type { Instance, Rules, Shift, Demand, Employee as EngineEmployee } from './instance';
export { buildModel, staticBlock, shiftsConflict, isWeekend, WEIGHTS } from './model';
export type { Model, Block } from './model';
export { validate } from './validate';
export type { Assignment as EngineAssignment, Violation } from './validate';
export { addedViolations, findViolations, neverKept, shiftKeyOf, OVERRIDABLE } from './findings';
export type { Found, Placed } from './findings';
export { evaluate } from './evaluate';
export type { Evaluation } from './evaluate';
export { explain } from './explain';
export { polish } from './polish';
export { checkLocks } from './locks';
export type { LockReport } from './locks';
export type { PolishResult } from './polish';
export type { Explanations, AssignmentExplanation, UnfilledExplanation } from './explain';
export { DAY, HORIZON, sunsetLocalMinutes, nightfallLocalMinutes } from './time';
export { solveHeuristic } from './solvers/heuristic';
export type { HeuristicResult } from './solvers/heuristic';
export { mulberry32 } from './rng';
export { runRace, pickFinal, diffAssignments, scheduleHash, RACE_DEFAULTS } from './race';
export type { Winner } from './race';
export type { RaceEvent, RaceOptions, ExactResult, ExactSolver, Change, KeptReason } from './race';
export { ledgerEntries, windowDeviation, fairnessReport } from './fairness';
export type { LedgerEntry, FairnessLine } from './fairness';
