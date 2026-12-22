import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiFailure } from '../setup/api';

// E06: the language toggle and the one-click "reset demo".

/** Switches he/en: remembered for the visitor, and `?lang=` follows so a shared URL opens in the same language. */
export function useLangSwitch() {
  const { i18n } = useTranslation();
  const other = i18n.language === 'en' ? 'he' : 'en';
  const go = () => {
    try { localStorage.setItem('lang', other); } catch { /* private mode: the URL still carries it */ }
    const u = new URL(location.href);
    u.searchParams.set('lang', other);
    location.assign(u.toString());
  };
  return { other, go };
}
export function LangToggle({ quiet = false }: { quiet?: boolean }) {
  const { t } = useTranslation();
  const { other, go } = useLangSwitch();
  return <button type="button" className={quiet ? 'txt' : 'txt underline underline-offset-4'} lang={other} onClick={go} data-testid="lang-toggle">{t('lang.other')}</button>;
}

/** Replaces the visitor's sandbox with a fresh seeded one (asks first: it throws this visit's changes away). A row of the menu. */
export function ResetDemo({ reset: replace = api.resetDemo }: { reset?: () => Promise<unknown> }) {
  const { t } = useTranslation();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const reset = async () => {
    setBusy(true); setMsg(null);
    try { await replace(); location.reload(); }
    catch (e) { setMsg(t(`errors.${e instanceof ApiFailure ? e.code : 'INTERNAL'}`, { defaultValue: t('demo.resetFailed') })); setAsk(false); setBusy(false); }
  };
  if (!ask) return <><button type="button" className="item" onClick={() => setAsk(true)} data-testid="reset-demo">{t('demo.reset')}</button>{msg && <p role="alert" className="px-3 text-sm text-danger" data-testid="reset-demo-msg">{msg}</p>}</>;
  return (
    <div role="group" aria-label={t('demo.reset')} className="space-y-2 p-2" data-testid="reset-demo-confirm">
      <p>{t('demo.resetWarn')}</p>
      <div className="flex gap-2">
        <button type="button" className="btn pri" disabled={busy} onClick={() => void reset()} data-testid="reset-demo-yes">{t('demo.resetYes')}</button>
        <button type="button" className="btn" onClick={() => setAsk(false)}>{t('demo.resetNo')}</button>
      </div>
    </div>
  );
}
