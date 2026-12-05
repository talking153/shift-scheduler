// Messages between the manager board and the solver worker (ADR-001 race, AD-3). Type-only: importing this file
// pulls no code into any bundle.
import type { WeekInput } from '@shift-scheduler/shared';
import type { FairnessLine, RaceEvent, RaceOptions } from '@shift-scheduler/engine';

export type ToWorker =
  | { type: 'warmup' }
  | { type: 'solve'; id: number; input: WeekInput; options?: RaceOptions };

export type FromWorker =
  | { type: 'highs-ready' }
  | { type: 'event'; id: number; event: RaceEvent }
  | { type: 'final'; id: number; winner: 'heuristic' | 'highs' | 'deep'; reason: string; objective: number; hash: string; fairness: (FairnessLine & { name: string })[] }
  | { type: 'error'; id: number; message: string };
