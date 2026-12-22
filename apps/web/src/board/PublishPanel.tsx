import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RuleSet } from '@shift-scheduler/shared';
import { api, ApiFailure, type BoardOverride, type PublishSummary } from '../setup/api';
import { dateOf } from '../setup/ui';
import { Sheet } from './BoardGrid';
import { CodeLine, type Names } from './texts';
import { assignKey, publishBlockers, type BoardView } from './view';

// Publish and republish (E05, INV-9, INV-10). Employees see the current published version only; edits on the board stay
// private until the manager publishes again. An employee's link is stable (the same link every time); resetting it is an explicit action on the links page.
export default function PublishPanel({ weekStart, view, ruleSet, names, overrides, assigned, busy, lang, refresh }: {
  weekStart: string; view: BoardView; ruleSet: RuleSet; names: Names; overrides: BoardOverride[]; assigned: number; busy: boolean; lang: 'he' | 'en'; refresh: unknown;
}) {
  const { t } = useTranslation();
  const urlOf = (token: string) => `${location.origin}/e/${token}${lang === 'en' ? '?lang=en' : ''}`;
  const [sum, setSum] = useState<PublishSummary | null>(null);
  const [open, setOpen] = useState(false);
  const [ack, setAck] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => { try { setSum(await api.published(weekStart)); } catch { setSum(null); } }, [weekStart]);
  useEffect(() => { setDone(null); setLinks({}); void load(); }, [load, refresh]);

  const publish = async () => {
    setWorking(true); setError(null);
    try {
      const r = await api.publish(weekStart, overrides.map(assignKey));
      setSum(r); setDone(r.version.n); setOpen(false); setAck(false);
    } catch (e) { setError(e instanceof ApiFailure ? t(`errors.${e.code}`, { defaultValue: t('board.pub.failed') }) : t('board.pub.failed')); }
    finally { setWorking(false); }
  };

  const prepare = async (employeeId: string) => {
    try {
      const tok = (await api.issueLinks(weekStart, employeeId)).links[0]?.token;
      if (!tok) { setError(t('links.lost')); return; }
      setLinks((l) => ({ ...l, [employeeId]: urlOf(tok) }));
    } catch { setError(t('board.pub.failed')); }
  };
  const sent = async (employeeId: string, n: number) => { try { setSum(await api.markResent(weekStart, n, employeeId)); } catch { /* the link was opened; the mark can be retried */ } };

  const state = sum?.state ?? 'unpublished';
  const cur = sum?.current ?? null;
  const blockers = publishBlockers(view, new Set(overrides.map(assignKey)));
  const canPublish = !busy && assigned > 0 && state !== 'published' && blockers.length === 0;
  const placedIn = (shift: string, role: string) => view.byKey.get(shift)?.slots.find((s) => s.role === role);
  const pending = cur ? cur.affectedEmployeeIds.filter((id) => !cur.resentEmployeeIds.includes(id)) : [];
  const from = dateOf(weekStart, 0, lang, { day: 'numeric', month: 'numeric' });

  return (
    <section className="rounded-lg border border-line-strong bg-surface p-4" aria-labelledby="pub-title" data-testid="publish">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="pub-title" className="sr-only">{t('board.pub.sheetTitle')}</h2>
        <p className="font-semibold" role="status" data-testid="pub-state" data-state={state}>{t(`board.pub.state.${state}`, { n: cur?.n ?? 0 })}</p>
        <button type="button" className="ms-auto min-h-11 rounded-md bg-primary px-5 font-semibold text-on-primary disabled:opacity-60" disabled={!canPublish} onClick={() => { setError(null); setOpen(true); }} data-testid="publish-btn">
          {cur ? t('board.pub.rebutton') : t('board.pub.button')}
        </button>
      </div>
      {blockers.length > 0 && !busy && (
        <div className="mt-3 rounded-md border-2 border-danger p-3" role="status" data-testid="publish-blocked">
          <h3 className="font-semibold text-danger">{t('board.pub.blocked.title')}</h3>
          <ul className="mt-1 list-disc space-y-1 ps-5 text-sm">
            {blockers.map((f, i) => {
              const shift = f.shifts.map((s) => names.shift(s)).join(t('board.listJoin'));
              const name = f.employeeId ? names.name(f.employeeId) : '';
              const role = f.role ? names.role(f.role) : '';
              const slot = f.shifts[0] && f.role ? placedIn(f.shifts[0], f.role) : undefined;
              return (
                <li key={i} data-testid="publish-blocked-item">
                  {f.code === 'OVERFILL' ? t('board.pub.blocked.overfill', { shift, role, placed: slot?.chips.length ?? 0, need: slot?.need ?? 0 })
                    : f.code === 'ROLE' ? t('board.pub.blocked.role', { shift, name, role })
                      : <><strong><bdi>{name}</bdi>{shift && ` · ${shift}`}</strong>: <CodeLine t={t} ruleSet={ruleSet} kind="violation" code={f.code} rule={f.rule} /> {t(f.overridable ? 'board.pub.blocked.adult' : 'board.pub.blocked.other')}</>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {error && !open && <p className="mt-2 text-danger" role="alert" data-testid="pub-error">{error}</p>}
      {done !== null && <p className="mt-2 font-semibold text-success" role="status" data-testid="pub-done">{t('board.pub.done', { n: done })}</p>}

      {cur && (
        <div className="mt-3" data-testid="affected">
          {pending.length === 0 ? <p className="text-sm text-muted">{t('board.pub.none')}</p> : (
            // A long list (everyone, after the first publish) starts collapsed, so the board stays on screen.
            <details key={cur.n} open={pending.length <= 3} data-testid="send-list">
              <summary className="min-h-11 cursor-pointer content-center font-display text-lg font-semibold">{t('board.pub.affectedTitle', { count: pending.length })}</summary>
              <p className="text-sm text-muted">{t('board.pub.affectedBody')}</p>
              <ul className="mt-2 space-y-2">
                {pending.map((id) => {
                  const url = links[id];
                  const name = names.name(id);
                  return (
                    <li key={id} className="flex flex-wrap items-center gap-2 rounded-md border border-line px-3 py-2" data-testid="affected-row" data-employee={id}>
                      <span className="min-w-28 flex-1 font-semibold">{name}</span>
                      {!url && <button type="button" className="min-h-11 rounded-md border-2 border-line-strong px-4 font-semibold" onClick={() => void prepare(id)} data-testid="prepare-link">{t('links.get')}</button>}
                      {url && (
                        <>
                          <a className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 font-semibold text-on-primary" target="_blank" rel="noreferrer" data-testid="wa-link"
                            href={`https://wa.me/?text=${encodeURIComponent(t('board.pub.waText', { name, from, url }))}`} onClick={() => void sent(id, cur.n)}>{t('board.pub.share')}</a>
                          <button type="button" className="min-h-11 rounded-md border-2 border-line-strong px-4 font-semibold" onClick={() => { void navigator.clipboard?.writeText(url); setCopied(id); }}>{copied === id ? t('board.pub.copied') : t('board.pub.copy')}</button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </div>
      )}

      {open && (
        <Sheet title={t('board.pub.sheetTitle')} onClose={() => setOpen(false)}>
          <div className="space-y-3 p-3" data-testid="publish-sheet">
            <p>{t('board.pub.sheetBody')}</p>
            {overrides.length > 0 && (
              <div className="space-y-2 rounded-md border border-warning p-3">
                <h3 className="font-semibold">{t('board.pub.ackTitle')}</h3>
                <p className="text-sm">{t('board.pub.ackBody')}</p>
                <ul className="space-y-1 text-sm">
                  {overrides.map((o) => (
                    <li key={assignKey(o)}><strong>{names.name(o.employeeId)}</strong> · {names.shift(o.shift)}
                      {view.found.filter((f) => f.employeeId === o.employeeId && f.overridable && f.shifts.includes(o.shift)).map((f) => <div key={`${f.code}${f.rule ?? ''}`}><CodeLine t={t} ruleSet={ruleSet} kind="violation" code={f.code} rule={f.rule} /></div>)}
                    </li>
                  ))}
                </ul>
                <label className="flex min-h-11 items-center gap-2 font-semibold"><input type="checkbox" className="size-5" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="ack" />{t('board.pub.ackConfirm')}</label>
              </div>
            )}
            {error && <p className="text-danger" role="alert">{error}</p>}
            <div className="flex flex-wrap gap-3">
              <button type="button" className="min-h-11 rounded-md bg-primary px-5 font-semibold text-on-primary disabled:opacity-60" disabled={working || (overrides.length > 0 && !ack)} onClick={() => void publish()} data-testid="publish-confirm">{t('board.pub.confirm')}</button>
              <button type="button" className="min-h-11 rounded-md border-2 border-line-strong px-5 font-semibold" onClick={() => setOpen(false)}>{t('board.pub.cancel')}</button>
            </div>
          </div>
        </Sheet>
      )}
    </section>
  );
}
