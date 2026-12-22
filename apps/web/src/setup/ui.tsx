// Small shared pieces for the setup screens: fields, error summary, the rule citation (MASTER 8a) and time helpers.
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { RuleSet } from '@shift-scheduler/shared';
import lawRules from '../i18n/lawRules.json';
import { ApiFailure } from './api';

export const inputCls = 'min-h-11 w-full rounded-md border border-ink/40 bg-surface px-3 py-2 text-ink';
export const btnCls = 'min-h-11 rounded-md border border-ink/40 bg-surface px-4 py-2 font-semibold text-ink disabled:opacity-60';
export const primaryBtnCls = 'min-h-11 rounded-md bg-primary px-4 py-2 font-semibold text-on-primary disabled:opacity-60';

/** A labelled control with its error next to it (WCAG: the label wraps the input, the error is announced). */
export function Field({ label, error, hint, children }: { label: string; error?: boolean; hint?: string; children: ReactNode }) {
  const { t } = useTranslation();
  const hintId = useId();
  return (
    <label className="block space-y-1">
      <span className="block font-semibold">{label}</span>
      {children}
      {hint && <span id={hintId} className="block text-sm text-muted">{hint}</span>}
      {error && <span role="alert" className="block text-sm text-danger">{t('setup.invalidField')}</span>}
    </label>
  );
}

/** Runs a save/delete call, tracks busy / error / saved, never shows raw server text (INV-7). */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiFailure | null>(null);
  const [saved, setSaved] = useState(false);
  async function run(fn: () => Promise<unknown>): Promise<boolean> {
    setBusy(true); setError(null); setSaved(false);
    try { await fn(); setSaved(true); return true; }
    catch (e) { setError(e instanceof ApiFailure ? e : new ApiFailure(0, 'INTERNAL', {})); return false; }
    finally { setBusy(false); }
  }
  return { busy, error, saved, run, clear: () => { setError(null); setSaved(false); } };
}

export function ErrorSummary({ error }: { error: ApiFailure | null }) {
  const { t } = useTranslation();
  if (!error) return null;
  return <p role="alert" className="rounded-md border border-danger px-3 py-2 text-danger">{error.code === 'INVALID_BODY' ? t('setup.fixFields') : t(`errors.${error.code}`, error.params as Record<string, string>)}</p>;
}

export function SavedNote({ show, deleted }: { show: boolean; deleted?: boolean }) {
  const { t } = useTranslation();
  return <span role="status" className="font-semibold text-success" data-testid="saved-note">{show ? t(deleted ? 'setup.deleted' : 'setup.saved') : ''}</span>;
}
/** The same note beside the saved row, where the manager is looking in a long list (the status above announces it). */
export function SavedRow() {
  const { t } = useTranslation();
  return <span aria-hidden="true" className="font-semibold text-success" data-testid="saved-row">{t('setup.saved')}</span>;
}
/** A list whose edit form closes on save: what was last saved, and a wrapper that records it. */
export function useSavedList(reload: () => Promise<void>) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [done, setDone] = useState<string | 'new' | 'deleted' | null>(null);
  return {
    editing, done,
    edit: (id: string | null) => { setDone(null); setEditing(id); },
    finish: async (what: string) => { setEditing(null); await reload(); setDone(what); },
  };
}

/** The rule ids a `law.*` key states or cites: `law.rule.<ID>` is rule <ID>; the others are listed in lawRules.json. */
export function lawIds(key: string): string[] {
  return key.startsWith('rule.') ? [key.slice(5)] : ((lawRules as Record<string, string[]>)[key] ?? []);
}

/** "Rule Y12 · unverified · Source: <label link>", rendered from the rule set (never typed into copy). */
export function Citation({ ruleSet, ids }: { ruleSet: RuleSet; ids: string[] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  return (
    <>
      {ids.filter((id) => id !== '*').map((id) => {
        const r = ruleSet.rules.find((x) => x.id === id);
        if (!r) return null;
        return (
          <span key={id} className="block text-sm text-muted">
            {t('setup.cite.rule')} <bdi>{id}</bdi> · {t(`setup.cite.${r.confidence}`)} · {t('setup.cite.source')}:{' '}
            {r.sources.map((k, i) => (
              <span key={k}>{i > 0 && ', '}<a className="underline" href={ruleSet.sources[k]!.url} target="_blank" rel="noreferrer">{ruleSet.sources[k]!.label[lang]}</a></span>
            ))}
          </span>
        );
      })}
    </>
  );
}

/** A legal line under `law.*` with its citation. `params` fill the placeholders. */
export function LawText({ ruleSet, k, params, className }: { ruleSet: RuleSet; k: string; params?: Record<string, string | number | boolean>; className?: string }) {
  const { t } = useTranslation();
  return <span className={className}><span className="block">{t(`law.${k}`, params ?? {})}</span><Citation ruleSet={ruleSet} ids={lawIds(k)} /></span>;
}

export function Disclaimer() {
  const { t } = useTranslation();
  return <p className="text-sm text-muted" data-testid="disclaimer">{t('law.disclaimer')}</p>;
}

// ---- time helpers: storage is minutes after local midnight (AD-11) ----
const pad = (n: number) => String(n).padStart(2, '0');
export const toHHMM = (min: number) => `${pad(Math.floor((min % 1440) / 60))}:${pad(min % 60)}`;
export function fromHHMM(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
/** Day name from the locale (0 = Sunday); 2026-12-06 is a Sunday. */
export function dayName(day: number, lang: string, style: 'long' | 'short' = 'long'): string {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en' : 'he-IL', { weekday: style }).format(new Date(2026, 11, 6 + day));
}
export const todayIso = () => new Date().toISOString().slice(0, 10);

/** A date `n` days after a YYYY-MM-DD week start, formatted in the active language. */
export function dateOf(weekStart: string, n: number, lang: string, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en' : 'he-IL', { ...opts, timeZone: 'UTC' }).format(new Date(Date.parse(`${weekStart}T00:00:00Z`) + n * 86400000));
}
