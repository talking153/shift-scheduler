import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { api, ApiFailure } from '../setup/api';
import { DemoBar } from '../demo/DemoBar';

// The public entry (E06, UJ-3): no login. One action creates the visitor's private demo café (or reuses the live one)
// and opens the board, which builds the first schedule on arrival.
export function DemoLanding() {
  const { t } = useTranslation();
  const go = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const build = async () => {
    setBusy(true); setError(null);
    try { await api.loadDemo(); go('/manager/week?build=1'); }
    catch (e) { setError(t(`errors.${e instanceof ApiFailure ? e.code : 'INTERNAL'}`)); setBusy(false); }
  };
  return (
    <main className="mx-auto max-w-2xl space-y-5 p-6">
      <div className="flex justify-end"><DemoBar /></div>
      <h1 className="font-display text-3xl font-extrabold">{t('landing.title')}</h1>
      <p className="text-lg text-muted">{t('landing.blurb')}</p>
      <button type="button" className="min-h-12 rounded-md bg-primary px-6 text-lg font-semibold text-on-primary disabled:opacity-60" disabled={busy} onClick={() => void build()} data-testid="build">{t('landing.build')}</button>
      {error && <p role="alert" className="text-danger" data-testid="landing-error">{error}</p>}
      <p className="text-sm text-muted">{t('landing.private')}</p>
    </main>
  );
}
