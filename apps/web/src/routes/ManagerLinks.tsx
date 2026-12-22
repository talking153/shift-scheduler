import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { TopBar } from '../ui/TopBar';
import { Check } from '../board/icons';
import { useLatest } from '../setup/useLatest';
import { api, ApiFailure, logFailure, type LinkStatus, type SetupData } from '../setup/api';
import { btnCls, ErrorSummary, Field, inputCls, primaryBtnCls, useAction } from '../setup/ui';

// Manager links (E03): issue each employee's personal availability link for a week, share it, see who has sent.
// The link of an employee for a week is stable: the server derives the same token every time (only its hash is stored),
// so it can be copied or shared again at any time. Only an explicit "reset link" replaces it (and cancels the old one).
const isSunday = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
function nextSunday(): string {
  const d = new Date(); d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
}

export default function ManagerLinks() {
  const { t, i18n } = useTranslation();
  const [sp, setSp] = useSearchParams();
  const [week, setWeek] = useState(() => { const from = sp.get('week'); return from && isSunday(from) ? from : nextSunday(); }); // the week the manager came from
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [status, setStatus] = useState<LinkStatus[]>([]);
  const [confirmReset, setConfirmReset] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [closedNote, setClosedNote] = useState<number | null>(null);
  const [noSession, setNoSession] = useState(false);
  const act = useAction();
  const ok = isSunday(week);
  const pickWeek = (w: string) => { setWeek(w); if (isSunday(w)) setSp((p) => { p.set('week', w); return p; }, { replace: true }); };
  const back = ok ? `?week=${week}` : '';

  const supersede = useLatest();
  const load = useCallback(async () => {
    const signal = supersede();
    try {
      const s = await api.setup(signal);
      if (signal.aborted) return;
      setSetup(s);
      const links = isSunday(week) ? (await api.linkStatus(week, signal)).links : [];
      if (!signal.aborted) setStatus(links);
    } catch (e) {
      if (signal.aborted) return;
      if (e instanceof ApiFailure && e.code === 'NO_SESSION') setNoSession(true); else logFailure('Loading the links', e);
    }
  }, [week, supersede]);
  useEffect(() => { setConfirmReset(null); void load(); }, [load]);

  const urlOf = (token: string) => `${location.origin}/e/${token}${i18n.language === 'en' ? '?lang=en' : ''}`;
  const issue = (employeeId?: string) => act.run(async () => {
    await api.issueLinks(week, employeeId);
    await load();
  });
  const stateOf = (id: string): string => {
    const s = status.find((x) => x.employeeId === id);
    return !s ? 'none' : s.submitted && s.state === 'accepting' ? 'submitted' : s.state;
  };

  const employees = (setup?.employees ?? []).filter((e) => e.active);
  return (
    <main>
      <TopBar brand={setup?.business.name} links={[{ to: `/manager/week${back}`, label: t('links.toBoard'), testId: 'to-board' }, { to: `/manager/setup${back}`, label: t('links.back'), testId: 'to-setup' }]}>
        <h1 className="page-title">{t('links.title')}</h1>
      </TopBar>
      <div className="rail" aria-hidden="true" />
      <div className="counter">
      {noSession && <p role="alert" className="slip alert mt-6">{t('errors.NO_SESSION')}</p>}
      {setup && (
        <>
          <div className="slip mt-6 space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t('links.week')} error={!ok}><input className={`${inputCls} sm:w-48`} dir="ltr" type="date" value={week} onChange={(e) => pickWeek(e.target.value)} /></Field>
            <button type="button" className={btnCls} onClick={() => void load()}>{t('links.refresh')}</button>
          </div>
          {!ok && <p role="alert" className="text-danger">{t('links.notSunday')}</p>}
          <ErrorSummary error={act.error} />
          <div className="flex flex-wrap gap-3">
            <button type="button" className={primaryBtnCls} disabled={!ok || act.busy || employees.length === 0} onClick={() => void issue()}>{t('links.issueAll')}</button>
            <button type="button" className={btnCls} disabled={!ok || act.busy} onClick={() => void act.run(async () => { setClosedNote((await api.closeWeek(week)).closed); await load(); })}>{t('links.close')}</button>
          </div>
          {closedNote !== null && <p role="status" className="text-muted">{t('links.closedCount', { count: closedNote })}</p>}
          <p className="text-sm text-muted">{t('links.stable')}</p>
          {employees.length === 0 && <p className="text-muted">{t('links.empty')}</p>}
          </div>
          <ul className="slip rows mt-4 py-1!">
            {employees.map((e) => {
              const token = status.find((x) => x.employeeId === e.id)?.token ?? null;
              const has = status.some((x) => x.employeeId === e.id);
              const url = token ? urlOf(token) : '';
              return (
                <li key={e.id} className="space-y-2" data-employee={e.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-lg font-bold">{e.name}</p>
                    <p className={`flex items-center gap-1 text-sm ${stateOf(e.id) === 'submitted' ? 'font-bold text-success' : 'text-muted'}`} data-testid="link-status">{stateOf(e.id) === 'submitted' && <Check size={16} />}{t(`links.status.${stateOf(e.id)}`)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!has && <button type="button" className={btnCls} disabled={!ok || act.busy} onClick={() => void issue(e.id)} data-testid="get-link">{t('links.get')}</button>}
                    {token && <button type="button" className={btnCls} onClick={() => { void navigator.clipboard?.writeText(url); setCopied(e.id); }}>{copied === e.id ? t('links.copied') : t('links.copy')}</button>}
                    {token && <a className={`${btnCls} content-center`} target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(t('links.waText', { name: e.name, week, url }))}`}>{t('links.whatsapp')}</a>}
                    {has && confirmReset !== e.id && <button type="button" className={btnCls} disabled={act.busy} onClick={() => setConfirmReset(e.id)} data-testid="reset-link">{t('links.reset')}</button>}
                    {has && <button type="button" className={btnCls} disabled={act.busy} onClick={() => void act.run(async () => { await api.revokeLink(week, e.id); await load(); })}>{t('links.revoke')}</button>}
                  </div>
                  {confirmReset === e.id && (
                    <div role="group" aria-label={t('links.reset')} className="space-y-2 rounded border-2 border-ink p-3" data-testid="reset-confirm">
                      <p>{t('links.resetWarn', { name: e.name })}</p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={primaryBtnCls} disabled={act.busy} data-testid="reset-yes" onClick={() => void act.run(async () => { await api.resetLink(week, e.id); setConfirmReset(null); await load(); })}>{t('links.resetYes')}</button>
                        <button type="button" className={btnCls} onClick={() => setConfirmReset(null)}>{t('links.resetNo')}</button>
                      </div>
                    </div>
                  )}
                  {has && !token && <p role="alert" className="text-danger">{t('links.lost')}</p>}
                  {token && <input readOnly dir="ltr" aria-label={t('links.copy')} className={`${inputCls} text-sm`} value={url} onFocus={(ev) => ev.currentTarget.select()} data-testid="link-url" />}
                </li>
              );
            })}
          </ul>
        </>
      )}
      </div>
    </main>
  );
}
