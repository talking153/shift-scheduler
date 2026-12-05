import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, ApiFailure, type LinkStatus, type SetupData } from '../setup/api';
import { btnCls, ErrorSummary, Field, inputCls, primaryBtnCls, useAction } from '../setup/ui';

// Manager links (E03): issue each employee's personal availability link for a week, share it, see who has sent.
// Only the token's hash is stored, so a link is shown once, right after it is created.
const isSunday = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
function nextSunday(): string {
  const d = new Date(); d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
}

export default function ManagerLinks() {
  const { t, i18n } = useTranslation();
  const [week, setWeek] = useState(nextSunday());
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [status, setStatus] = useState<LinkStatus[]>([]);
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [closedNote, setClosedNote] = useState<number | null>(null);
  const [noSession, setNoSession] = useState(false);
  const act = useAction();
  const ok = isSunday(week);

  const load = useCallback(async () => {
    try {
      const s = await api.setup(); setSetup(s);
      setStatus(isSunday(week) ? (await api.linkStatus(week)).links : []);
    } catch (e) { if (e instanceof ApiFailure && e.code === 'NO_SESSION') setNoSession(true); }
  }, [week]);
  useEffect(() => { setTokens({}); void load(); }, [load]);

  const urlOf = (token: string) => `${location.origin}/e/${token}${i18n.language === 'en' ? '?lang=en' : ''}`;
  const issue = (employeeId?: string) => act.run(async () => {
    const { links } = await api.issueLinks(week, employeeId);
    setTokens((cur) => ({ ...cur, ...Object.fromEntries(links.map((l) => [l.employeeId, l.token])) }));
    await load();
  });
  const stateOf = (id: string): string => {
    const s = status.find((x) => x.employeeId === id);
    return !s ? 'none' : s.submitted && s.state === 'accepting' ? 'submitted' : s.state;
  };

  const employees = (setup?.employees ?? []).filter((e) => e.active);
  return (
    <main className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">{t('links.title')}</h1>
        <Link className={`${btnCls} content-center`} to="/manager/setup">{t('links.back')}</Link>
      </header>
      {noSession && <p role="alert" className="text-danger">{t('errors.NO_SESSION')}</p>}
      {setup && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t('links.week')} error={!ok}><input className={`${inputCls} sm:w-48`} dir="ltr" type="date" value={week} onChange={(e) => setWeek(e.target.value)} /></Field>
            <button type="button" className={btnCls} onClick={() => void load()}>{t('links.refresh')}</button>
          </div>
          {!ok && <p role="alert" className="text-danger">{t('links.notSunday')}</p>}
          <ErrorSummary error={act.error} />
          <div className="flex flex-wrap gap-3">
            <button type="button" className={primaryBtnCls} disabled={!ok || act.busy || employees.length === 0} onClick={() => void issue()}>{t('links.issueAll')}</button>
            <button type="button" className={btnCls} disabled={!ok || act.busy} onClick={() => void act.run(async () => { setClosedNote((await api.closeWeek(week)).closed); await load(); })}>{t('links.close')}</button>
          </div>
          {closedNote !== null && <p role="status" className="text-muted">{t('links.closedCount', { count: closedNote })}</p>}
          <p className="text-sm text-muted">{t('links.once')}</p>
          {employees.length === 0 && <p className="text-muted">{t('links.empty')}</p>}
          <ul className="space-y-3">
            {employees.map((e) => {
              const token = tokens[e.id];
              const url = token ? urlOf(token) : '';
              return (
                <li key={e.id} className="space-y-2 rounded-md border border-ink/30 bg-surface p-3" data-employee={e.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{e.name}</p>
                    <p className="text-sm text-muted" data-testid="link-status">{t(`links.status.${stateOf(e.id)}`)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btnCls} disabled={!ok || act.busy} onClick={() => void issue(e.id)}>{t('links.reissue')}</button>
                    {token && <button type="button" className={btnCls} onClick={() => { void navigator.clipboard?.writeText(url); setCopied(e.id); }}>{copied === e.id ? t('links.copied') : t('links.copy')}</button>}
                    {token && <a className={`${btnCls} content-center`} target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(t('links.waText', { name: e.name, week, url }))}`}>{t('links.whatsapp')}</a>}
                    {status.some((s) => s.employeeId === e.id) && <button type="button" className={btnCls} disabled={act.busy} onClick={() => void act.run(async () => { await api.revokeLink(week, e.id); setTokens(({ [e.id]: _gone, ...rest }) => rest); await load(); })}>{t('links.revoke')}</button>}
                  </div>
                  {token && <input readOnly dir="ltr" aria-label={t('links.copy')} className={`${inputCls} text-sm`} value={url} onFocus={(ev) => ev.currentTarget.select()} data-testid="link-url" />}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
