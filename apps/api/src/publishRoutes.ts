// Publish (E05, behind the session). A published version is an immutable snapshot of the stored board (AD-10, INV-10);
// employees read only the current version, so editing the board never changes what they see until an explicit republish.
// The same validator gate as the board save runs again here (AD-4); adults' flagged overrides need an explicit acknowledgment
// at publish (INV-9) and are recorded on the version. Minors' rules and structural errors are never publishable.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { findViolations, toInstance } from '@shift-scheduler/engine';
import { ApiError, parseBody } from './errors.ts';
import { akey, assembleInput, gate, livePlacements, week } from './boardRoutes.ts';
import type { Override, PublishedVersion, Repo } from './repo.ts';

const Publish = z.object({ acknowledge: z.array(z.string()).optional() }).strict();
const Resent = z.object({ employeeId: z.string().min(1) }).strict();

type Slim = { shift: string; role: string; employeeId: string };
const same = (a: Slim[], b: Slim[]) => a.length === b.length && new Set(a.map(akey)).size === new Set([...a, ...b].map(akey)).size;

/** Employees whose set of shifts differs between two versions (everyone assigned, when there is no earlier one). */
export function affectedEmployees(prev: Slim[], next: Slim[]): string[] {
  const of = (list: Slim[]) => { const m = new Map<string, Set<string>>(); for (const a of list) (m.get(a.employeeId) ?? m.set(a.employeeId, new Set()).get(a.employeeId)!).add(`${a.shift}|${a.role}`); return m; };
  const [p, n] = [of(prev), of(next)];
  return [...new Set([...p.keys(), ...n.keys()])].filter((e) => {
    const [x, y] = [p.get(e) ?? new Set<string>(), n.get(e) ?? new Set<string>()];
    return x.size !== y.size || [...x].some((k) => !y.has(k));
  }).sort();
}

export type WeekState = 'unpublished' | 'published' | 'editing';

export function publishRouter(repo: Repo, bidOf: (req: Request) => string, now: () => Date): Router {
  const r = Router();

  const summary = async (bid: string, weekStart: string) => {
    const [versions, draft] = await Promise.all([repo.published.list(bid, weekStart), repo.weeks.get(bid, weekStart)]);
    const cur = versions[versions.length - 1] ?? null;
    const state: WeekState = !cur ? 'unpublished' : same(cur.assignments, await livePlacements(repo, bid, draft?.assignments ?? [])) ? 'published' : 'editing';
    return {
      state,
      current: cur && { n: cur.n, publishedAt: cur.publishedAt, affectedEmployeeIds: cur.affectedEmployeeIds, resentEmployeeIds: await repo.published.resent(bid, weekStart, cur.n), overrideAcks: cur.overrideAcks },
      versions: versions.map((v: PublishedVersion) => ({ n: v.n, publishedAt: v.publishedAt, affectedCount: v.affectedEmployeeIds.length })),
    };
  };

  r.get('/weeks/:weekStart/published', async (req, res) => { res.json(await summary(bidOf(req), week(req))); });

  r.post('/weeks/:weekStart/publish', async (req, res) => {
    const weekStart = week(req), bid = bidOf(req);
    const body = parseBody(Publish, req.body ?? {});
    const stored = await repo.weeks.get(bid, weekStart);
    const draft = { assignments: await livePlacements(repo, bid, stored?.assignments ?? []) };
    if (draft.assignments.length === 0) throw new ApiError(409, 'EMPTY_WEEK');
    const prev = await repo.published.current(bid, weekStart);
    if (prev && same(prev.assignments, draft.assignments)) throw new ApiError(409, 'NO_CHANGES');
    // Validate what is stored right now (the setup or availability may have changed since the draft was saved).
    const inp = await assembleInput(repo, bid, weekStart, draft.assignments);
    const found = findViolations(toInstance(inp), draft.assignments);
    const { flagged } = gate(found, draft.assignments, new Set(body.acknowledge ?? []));
    const overrideAcks: Override[] = [...flagged].map(([k, codes]) => { const [shift = '', role = '', employeeId = ''] = k.split('|'); return { shift, role, employeeId, codes: [...codes] }; });
    const version = await repo.published.append(bid, {
      weekStart, assignments: draft.assignments, overrideAcks,
      affectedEmployeeIds: affectedEmployees(prev?.assignments ?? [], draft.assignments), publishedAt: now().toISOString(),
    });
    res.status(201).json({ version: { n: version.n }, ...(await summary(bid, weekStart)) });
  });

  r.post('/weeks/:weekStart/published/:n/resent', async (req, res) => {
    const weekStart = week(req), bid = bidOf(req);
    const n = Number(req.params.n);
    const { employeeId } = parseBody(Resent, req.body);
    const cur = await repo.published.current(bid, weekStart);
    if (!cur || cur.n !== n || !cur.affectedEmployeeIds.includes(employeeId)) throw new ApiError(404, 'NOT_FOUND');
    await repo.published.markResent(bid, weekStart, n, employeeId);
    res.json(await summary(bid, weekStart));
  });
  return r;
}
