import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { api, ApiFailure, logFailure, type SetupData } from '../setup/api';
import { useLatest } from '../setup/useLatest';
import { BusinessSection, EmployeesSection, RolesSection } from '../setup/PeopleSections';
import { RulesSection, TemplatesSection } from '../setup/ShiftSections';
import { TopBar } from '../ui/TopBar';
import { btnCls, Disclaimer, ErrorSummary, primaryBtnCls, useAction } from '../setup/ui';

// Manager setup (E02): business, roles, employees, shift templates and the rule set, on one page. No solver import
// here (AD-15): the week board is the only manager route that reaches the worker.
const TABS = ['business', 'roles', 'employees', 'templates', 'rules'] as const;
type Tab = (typeof TABS)[number];
type State = 'loading' | 'welcome' | 'ready' | 'error';

export default function ManagerSetup() {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<State>('loading');
  const [data, setData] = useState<SetupData | null>(null);
  const [tab, setTab] = useState<Tab>('business');
  const act = useAction();
  const [sp] = useSearchParams();
  const week = sp.get('week') ? `?week=${encodeURIComponent(sp.get('week')!)}` : ''; // carried between the manager screens

  const supersede = useLatest();
  const reload = useCallback(async () => {
    const signal = supersede();
    try { const d = await api.setup(signal); if (signal.aborted) return; setData(d); setState('ready'); }
    catch (e) {
      if (signal.aborted) return;
      const welcome = e instanceof ApiFailure && e.code === 'NO_SESSION';
      if (!welcome) logFailure('Loading the setup', e);
      setState(welcome ? 'welcome' : 'error');
    }
  }, [supersede]);
  useEffect(() => { void reload(); }, [reload]);

  const start = (fn: () => Promise<unknown>) => act.run(async () => { await fn(); await reload(); });

  return (
    <main>
      <TopBar brand={<span data-testid="business-name">{data?.business.name}</span>} links={state === 'ready' ? [{ to: `/manager/week${week}`, label: t('setup.toBoard'), testId: 'to-board' }, { to: `/manager/links${week}`, label: t('landing.toLinks'), testId: 'to-links' }] : []}>
        <h1 className="page-title">{t('setup.title')}</h1>
      </TopBar>
      <div className="rail" aria-hidden="true" />
      <div className="counter">
      {state === 'loading' && <p className="py-6 text-muted" role="status">{t('setup.loading')}</p>}
      {state === 'error' && <p role="alert" className="text-danger">{t('setup.loadFailed')}</p>}

      {state === 'welcome' && (
        <section className="slip mt-6 space-y-4 p-6!" aria-labelledby="welcome-title">
          <h2 id="welcome-title" className="text-2xl font-extrabold">{t('setup.welcome.title')}</h2>
          <p>{t('setup.welcome.intro')}</p>
          <ErrorSummary error={act.error} />
          <div className="flex flex-wrap gap-3">
            <button type="button" className={primaryBtnCls} disabled={act.busy} onClick={() => void start(() => api.createBusiness())}>{t('setup.welcome.blank')}</button>
            <button type="button" className={btnCls} disabled={act.busy} onClick={() => void start(() => api.loadDemo())}>{t('setup.welcome.demo')}</button>
          </div>
        </section>
      )}

      {state === 'ready' && data && (
        <>
          <div role="tablist" aria-label={t('setup.title')} className="tabs">
            {TABS.map((id) => (
              <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
                onKeyDown={(e) => {
                  const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                  if (!dir) return;
                  // Arrow keys follow the visual direction: in RTL the right arrow goes to the previous tab.
                  const step = document.documentElement.dir === 'rtl' ? -dir : dir;
                  const next = TABS[(TABS.indexOf(id) + step + TABS.length) % TABS.length]!;
                  setTab(next); document.getElementById(`tab-${next}`)?.focus();
                }}>
                {t(`setup.tabs.${id}`)}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="slip p-5!" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} key={tab}>
            {tab === 'business' && <BusinessSection data={data} reload={reload} />}
            {tab === 'roles' && <RolesSection data={data} reload={reload} />}
            {tab === 'employees' && <EmployeesSection data={data} reload={reload} />}
            {tab === 'templates' && <TemplatesSection data={data} reload={reload} />}
            {tab === 'rules' && <RulesSection data={data} reload={reload} />}
          </div>
          <footer className="mt-6 space-y-3">
            <Disclaimer />
            <ErrorSummary error={act.error} />
            <button type="button" className={btnCls} disabled={act.busy} onClick={() => { if (window.confirm(t('setup.confirmDemo'))) void start(() => api.resetDemo()); }}>{t('setup.demoAgain')}</button>
          </footer>
        </>
      )}
      </div>
    </main>
  );
}
