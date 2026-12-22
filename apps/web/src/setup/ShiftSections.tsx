// Setup screens, second half (E02 story 2.6): shift templates with staffing and the break field, and the rule list.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ShiftTemplate } from '@shift-scheduler/shared';
import { api, type SetupData, type TemplateBody } from './api';
import { btnCls, Citation, dayName, Disclaimer, ErrorSummary, Field, fromHHMM, inputCls, LawText, primaryBtnCls, SavedNote, SavedRow, toHHMM, useAction, useSavedList } from './ui';

interface SectionProps { data: SetupData; reload: () => Promise<void> }
const DAYS = [0, 1, 2, 3, 4, 5, 6];

// ---------------------------------------------------------------- shift templates
export function TemplatesSection({ data, reload }: SectionProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const { editing, done, edit, finish } = useSavedList(reload);
  const roleLabel = (id: string) => data.business.roles.find((r) => r.id === id)?.label[lang] ?? id;
  return (
    <section className="space-y-4" aria-labelledby="templates-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="templates-title" className="font-display text-xl font-semibold">{t('setup.templates.title')}</h2>
        <span className="ms-auto"><SavedNote show={done !== null} deleted={done === 'deleted'} /></span>
        <button type="button" className={primaryBtnCls} onClick={() => edit('new')} disabled={editing === 'new'}>{t('setup.templates.add')}</button>
      </div>
      {editing === 'new' && <TemplateForm data={data} onDone={(d) => finish(d ? 'deleted' : 'new')} onCancel={() => edit(null)} />}
      {data.templates.length === 0 && editing !== 'new' && <p className="text-muted">{t('setup.templates.empty')}</p>}
      <ul className="space-y-3">
        {data.templates.map((tpl) => (
          <li key={tpl.id} className="rounded-md border border-ink/30 bg-surface p-3">
            {editing === tpl.id ? (
              <TemplateForm data={data} initial={tpl} onDone={(d) => finish(d ? 'deleted' : tpl.id)} onCancel={() => edit(null)} />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">{tpl.label[lang]} · <bdi>{toHHMM(tpl.start)}–{toHHMM(tpl.end)}</bdi></p>
                  <p className="text-sm text-muted">
                    {[...tpl.days].sort().map((d) => dayName(d, lang, 'short')).join(' ')}
                    {Object.entries(tpl.staffing).length > 0 && ` · ${Object.entries(tpl.staffing).map(([r, n]) => `${roleLabel(r)} ${n}`).join(', ')}`}
                    {tpl.breakMin ? ` · ${t('setup.templates.breakShort', { min: tpl.breakMin })}` : ''}
                  </p>
                </div>
                <span className="flex items-center gap-3">{done === tpl.id && <SavedRow />}<button type="button" className={btnCls} onClick={() => edit(tpl.id)}>{t('setup.edit')}</button></span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function TemplateForm({ data, initial, onDone, onCancel }: { data: SetupData; initial?: ShiftTemplate; onDone: (deleted?: boolean) => Promise<void>; onCancel: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const [he, setHe] = useState(initial?.label.he ?? '');
  const [en, setEn] = useState(initial?.label.en ?? '');
  const [days, setDays] = useState<number[]>(initial?.days ?? []);
  const [start, setStart] = useState(initial ? toHHMM(initial.start) : '07:00');
  const [end, setEnd] = useState(initial ? toHHMM(initial.end) : '15:00');
  const [endsNext, setEndsNext] = useState(initial ? initial.end >= 1440 : false);
  const [requiresLead, setRequiresLead] = useState(initial?.requiresLead ?? true);
  const [closing, setClosing] = useState(initial?.closing ?? false);
  const [breakMin, setBreakMin] = useState(initial?.breakMin === undefined ? '' : String(initial.breakMin));
  const [staffing, setStaffing] = useState<Record<string, string>>(Object.fromEntries(Object.entries(initial?.staffing ?? {}).map(([k, v]) => [k, String(v)])));
  const act = useAction();
  const bad = (f: string) => act.error?.fields.has(f) ?? false;
  const staffRoles = data.business.roles.filter((r) => r.id !== data.business.leadRole); // staffing excludes the lead

  const body = (): TemplateBody => {
    const s = fromHHMM(start) ?? -1;
    const e = (fromHHMM(end) ?? -1) + (endsNext ? 1440 : 0);
    return {
      label: { he, en }, days: [...days].sort(), start: s, end: e, requiresLead, closing,
      staffing: Object.fromEntries(Object.entries(staffing).filter(([, n]) => Number(n) > 0).map(([r, n]) => [r, Number(n)])),
      ...(breakMin ? { breakMin: Number(breakMin) } : {}),
    };
  };
  const save = () => act.run(async () => { if (initial) await api.putTemplate(initial.id, body()); else await api.addTemplate(body()); await onDone(); });

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }} aria-label={initial?.label[lang] ?? t('setup.templates.add')}>
      <ErrorSummary error={act.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('setup.templates.labelHe')} error={bad('label')}><input className={inputCls} value={he} onChange={(e) => setHe(e.target.value)} required /></Field>
        <Field label={t('setup.templates.labelEn')} error={bad('label')}><input className={inputCls} dir="ltr" value={en} onChange={(e) => setEn(e.target.value)} required /></Field>
      </div>
      <fieldset>
        <legend className="font-semibold">{t('setup.templates.days')}</legend>
        <div className="flex flex-wrap gap-x-4">
          {DAYS.map((d) => (
            <label key={d} className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-5" checked={days.includes(d)} onChange={() => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))} />{dayName(d, lang)}</label>
          ))}
        </div>
        {bad('days') && <span role="alert" className="block text-sm text-danger">{t('setup.invalidField')}</span>}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
        <Field label={t('setup.templates.start')} error={bad('start')}><input className={inputCls} dir="ltr" type="time" value={start} onChange={(e) => setStart(e.target.value)} required /></Field>
        <Field label={t('setup.templates.end')} error={bad('end')}><input className={inputCls} dir="ltr" type="time" value={end} onChange={(e) => setEnd(e.target.value)} required /></Field>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={endsNext} onChange={(e) => setEndsNext(e.target.checked)} />{t('setup.templates.endsNext')}</label>
      </div>
      <div className="grid gap-x-6 sm:grid-cols-2">
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={requiresLead} onChange={(e) => setRequiresLead(e.target.checked)} />{t('setup.templates.requiresLead')}</label>
        <div>
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={closing} onChange={(e) => setClosing(e.target.checked)} />{t('setup.templates.closing')}</label>
          <p className="text-sm text-muted">{t('setup.templates.closingHelp')}</p>
        </div>
      </div>
      <Field label={t('setup.templates.break')} hint={t('setup.templates.breakHelp')} error={bad('breakMin')}>
        <input className={`${inputCls} sm:max-w-40`} dir="ltr" type="number" min="0" max="240" step="5" value={breakMin} onChange={(e) => setBreakMin(e.target.value)} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="font-semibold">{t('setup.templates.staffing')}</legend>
        <p className="text-sm text-muted">{t('setup.templates.staffingHelp')}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {staffRoles.map((r) => (
            <Field key={r.id} label={r.label[lang]} error={bad('staffing')}>
              <input className={inputCls} dir="ltr" type="number" min="0" max="20" value={staffing[r.id] ?? ''} placeholder="0" onChange={(e) => setStaffing({ ...staffing, [r.id]: e.target.value })} />
            </Field>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={primaryBtnCls} disabled={act.busy}>{t('setup.save')}</button>
        <button type="button" className={btnCls} onClick={onCancel}>{t('setup.cancel')}</button>
        {initial && <button type="button" className={`${btnCls} ms-auto`} disabled={act.busy} onClick={() => { if (window.confirm(t('setup.templates.confirmDelete'))) void act.run(async () => { await api.deleteTemplate(initial.id); await onDone(true); }); }}>{t('setup.remove')}</button>}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- rule set
export function RulesSection({ data, reload }: SectionProps) {
  const { t } = useTranslation();
  const act = useAction();
  return (
    <section className="space-y-4" aria-labelledby="rules-title">
      <h2 id="rules-title" className="font-display text-xl font-semibold">{t('setup.rules.title')}</h2>
      <p className="text-muted">{t('setup.rules.intro')}</p>
      <p className="text-muted"><LawText ruleSet={data.ruleSet} k="minorLocked" /></p>
      <Disclaimer />
      <ErrorSummary error={act.error} />
      <ul className="space-y-3">
        {data.ruleSet.rules.map((r) => {
          const locked = r.applies === 'minor';
          return (
            <li key={r.id} className="rounded-md border border-ink/30 bg-surface p-3" data-rule={r.id}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {/* The margin sits on a span in the page's direction: a bdi takes its own (LTR) direction from "A1". */}
                  <p><span className="me-2 font-bold"><bdi>{r.id}</bdi></span>{t(`law.rule.${r.id}`, r.params as Record<string, string>)}</p>
                  <Citation ruleSet={data.ruleSet} ids={[r.id]} />
                </div>
                <label className="flex min-h-11 shrink-0 items-center gap-2">
                  <input type="checkbox" className="size-5" checked={r.enabled} disabled={locked || act.busy} aria-label={`${t('setup.rules.enabled')} ${r.id}`}
                    onChange={(e) => void act.run(async () => { await api.setRule(r.id, e.target.checked); await reload(); })} />
                  {locked ? t('setup.rules.locked') : t('setup.rules.enabled')}
                </label>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
