import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DemoBar } from '../demo/DemoBar';
import { Link, useSearchParams } from 'react-router';
import { api, ApiFailure, type SetupData } from '../setup/api';
import { BusinessSection, EmployeesSection, RolesSection } from '../setup/PeopleSections';
import { RulesSection, TemplatesSection } from '../setup/ShiftSections';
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

  const reload = useCallback(async () => {
    try { setData(await api.setup()); setState('ready'); }
    catch (e) { setState(e instanceof ApiFailure && e.code === 'NO_SESSION' ? 'welcome' : 'error'); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const start = (fn: () => Promise<unknown>) => act.run(async () => { await fn(); await reload(); });

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">{t('setup.title')}</h1>
          {data && <p className="text-muted" data-testid="business-name">{data.business.name}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DemoBar />
          {state === 'ready' && <Link className={`${btnCls} content-center`} to={`/manager/links${week}`} data-testid="to-links">{t('landing.toLinks')}</Link>}
          {state === 'ready' && <Link className={`${btnCls} content-center`} to={`/manager/week${week}`} data-testid="to-board">{t('setup.toBoard')}</Link>}
        </div>
      </header>

      {state === 'loading' && <p className="text-muted" role="status">{t('setup.loading')}</p>}
      {state === 'error' && <p role="alert" className="text-danger">{t('setup.loadFailed')}</p>}

      {state === 'welcome' && (
        <section className="space-y-4" aria-labelledby="welcome-title">
          <h2 id="welcome-title" className="font-display text-xl font-semibold">{t('setup.welcome.title')}</h2>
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
          <div role="tablist" aria-label={t('setup.title')} className="flex gap-1 overflow-x-auto border-b border-ink/30">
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
                }}
                className={`min-h-11 shrink-0 border-b-2 px-4 font-semibold ${tab === id ? 'border-primary text-primary' : 'border-transparent text-muted'}`}>
                {t(`setup.tabs.${id}`)}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} key={tab}>
            {tab === 'business' && <BusinessSection data={data} reload={reload} />}
            {tab === 'roles' && <RolesSection data={data} reload={reload} />}
            {tab === 'employees' && <EmployeesSection data={data} reload={reload} />}
            {tab === 'templates' && <TemplatesSection data={data} reload={reload} />}
            {tab === 'rules' && <RulesSection data={data} reload={reload} />}
          </div>
          <footer className="space-y-3 border-t border-ink/30 pt-4">
            <Disclaimer />
            <ErrorSummary error={act.error} />
            <button type="button" className={btnCls} disabled={act.busy} onClick={() => { if (window.confirm(t('setup.confirmDemo'))) void start(() => api.resetDemo()); }}>{t('setup.demoAgain')}</button>
          </footer>
        </>
      )}
    </main>
  );
}
