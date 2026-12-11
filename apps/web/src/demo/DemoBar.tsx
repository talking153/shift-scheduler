import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiFailure } from '../setup/api';

// E06: the language toggle and the one-click "reset demo", shown on every manager screen and the landing.
const btn = 'inline-flex min-h-11 items-center rounded-md border-2 border-line-strong px-4 font-semibold';

/** Switches he/en: remembered for the visitor, and `?lang=` follows so a shared URL opens in the same language. */
export function LangToggle() {
  const { t, i18n } = useTranslation();
  const other = i18n.language === 'en' ? 'he' : 'en';
  const go = () => {
    try { localStorage.setItem('lang', other); } catch { /* private mode: the URL still carries it */ }
    const u = new URL(location.href);
    u.searchParams.set('lang', other);
    location.assign(u.toString());
  };
  return <button type="button" className={btn} lang={other} onClick={go} data-testid="lang-toggle">{t('lang.other')}</button>;
}

/** Replaces the visitor's sandbox with a fresh seeded one (asks first: it throws this visit's changes away). */
export function ResetDemo() {
  const { t } = useTranslation();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const reset = async () => {
    setBusy(true); setMsg(null);
    try {
      await api.resetDemo();
      setAsk(false);
      if (location.pathname === '/') setMsg(t('demo.resetDone')); else location.reload();
    } catch (e) { setMsg(t(`errors.${e instanceof ApiFailure ? e.code : 'INTERNAL'}`, { defaultValue: t('demo.resetFailed') })); setAsk(false); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!ask && <button type="button" className={btn} onClick={() => setAsk(true)} data-testid="reset-demo">{t('demo.reset')}</button>}
      {ask && (
        <div role="group" aria-label={t('demo.reset')} className="flex flex-wrap items-center gap-2 rounded-md border border-line-strong p-2" data-testid="reset-demo-confirm">
          <span>{t('demo.resetWarn')}</span>
          <button type="button" className={`${btn} bg-primary text-on-primary`} disabled={busy} onClick={() => void reset()} data-testid="reset-demo-yes">{t('demo.resetYes')}</button>
          <button type="button" className={btn} onClick={() => setAsk(false)}>{t('demo.resetNo')}</button>
        </div>
      )}
      {msg && <span role="status" data-testid="reset-demo-msg">{msg}</span>}
    </div>
  );
}

export function DemoBar() {
  return <div className="flex flex-wrap items-center gap-2"><ResetDemo /><LangToggle /></div>;
}
