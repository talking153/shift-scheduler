// Setup screens, first half (E02 story 2.5): business, roles and employees.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ageOn, type Business, type Employee } from '@shift-scheduler/shared';
import { api, type EmployeeBody, type SetupData } from './api';
import { btnCls, ErrorSummary, Field, inputCls, LawText, primaryBtnCls, SavedNote, SavedRow, todayIso, useAction, useSavedList } from './ui';

interface SectionProps { data: SetupData; reload: () => Promise<void> }

// ---------------------------------------------------------------- business
export function BusinessSection({ data, reload }: SectionProps) {
  const { t, i18n } = useTranslation();
  const b = data.business;
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const [name, setName] = useState(b.name);
  const [place, setPlace] = useState(b.location.name);
  const [lat, setLat] = useState(String(b.location.lat));
  const [lon, setLon] = useState(String(b.location.lon));
  const [rest, setRest] = useState(b.operatesOnWeeklyRestDay);
  const [lead, setLead] = useState(b.leadRole);
  const act = useAction();
  const bad = (f: string) => act.error?.fields.has(f) ?? false;

  const save = () => act.run(async () => {
    await api.patchBusiness({ name, location: { name: place, lat: Number(lat), lon: Number(lon) }, operatesOnWeeklyRestDay: rest, leadRole: lead });
    await reload();
  });

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }} aria-label={t('setup.tabs.business')}>
      <ErrorSummary error={act.error} />
      <Field label={t('setup.business.name')} error={bad('name')}><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></Field>
      <fieldset className="space-y-3">
        <legend className="font-semibold">{t('setup.business.location')}</legend>
        <p className="text-sm text-muted">{t('setup.business.locationHelp')}</p>
        <Field label={t('setup.business.locationName')} error={bad('location')}><input className={inputCls} value={place} onChange={(e) => setPlace(e.target.value)} required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('setup.business.lat')} error={bad('location')}><input className={inputCls} dir="ltr" type="number" step="any" value={lat} onChange={(e) => setLat(e.target.value)} required /></Field>
          <Field label={t('setup.business.lon')} error={bad('location')}><input className={inputCls} dir="ltr" type="number" step="any" value={lon} onChange={(e) => setLon(e.target.value)} required /></Field>
        </div>
      </fieldset>
      <Field label={t('setup.business.lead')} hint={t('setup.business.leadHelp')} error={bad('leadRole')}>
        <select className={inputCls} value={lead} onChange={(e) => setLead(e.target.value)}>
          {b.roles.map((r) => <option key={r.id} value={r.id}>{r.label[lang]}</option>)}
        </select>
      </Field>
      <div className="space-y-1">
        <label className="flex min-h-11 items-center gap-3 font-semibold">
          <input type="checkbox" className="size-5" checked={rest} onChange={(e) => setRest(e.target.checked)} /> {t('law.restDayLabel')}
        </label>
        {rest && <p role="note" className="rounded-md border border-ink/40 px-3 py-2"><LawText ruleSet={data.ruleSet} k="restDayWarning" /></p>}
      </div>
      <div className="flex items-center gap-3"><button type="submit" className={primaryBtnCls} disabled={act.busy}>{t('setup.save')}</button><SavedNote show={act.saved} /></div>
    </form>
  );
}

// ---------------------------------------------------------------- roles
export function RolesSection({ data, reload }: SectionProps) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState({ he: '', en: '' });
  const act = useAction();
  return (
    <section className="space-y-4" aria-labelledby="roles-title">
      <div className="flex flex-wrap items-center gap-3"><h2 id="roles-title" className="font-display text-xl font-semibold">{t('setup.roles.title')}</h2><SavedNote show={act.saved} /></div>
      <ErrorSummary error={act.error} />
      <ul className="space-y-3">
        {data.business.roles.map((r) => <RoleRow key={`${r.id}-${r.label.he}-${r.label.en}`} role={r} isLead={data.business.leadRole === r.id} reload={reload} onError={act} />)}
      </ul>
      <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); void act.run(async () => { await api.addRole(adding); setAdding({ he: '', en: '' }); await reload(); }); }}>
        <Field label={t('setup.roles.heLabel')}><input className={inputCls} value={adding.he} onChange={(e) => setAdding({ ...adding, he: e.target.value })} required /></Field>
        <Field label={t('setup.roles.enLabel')}><input className={inputCls} dir="ltr" value={adding.en} onChange={(e) => setAdding({ ...adding, en: e.target.value })} required /></Field>
        <button type="submit" className={primaryBtnCls} disabled={act.busy}>{t('setup.roles.add')}</button>
      </form>
    </section>
  );
}

function RoleRow({ role, isLead, reload, onError }: { role: Business['roles'][number]; isLead: boolean; reload: () => Promise<void>; onError: ReturnType<typeof useAction> }) {
  const { t } = useTranslation();
  const [he, setHe] = useState(role.label.he);
  const [en, setEn] = useState(role.label.en);
  const dirty = he !== role.label.he || en !== role.label.en;
  return (
    <li className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
      <Field label={t('setup.roles.heLabel')}><input className={inputCls} value={he} onChange={(e) => setHe(e.target.value)} /></Field>
      <Field label={t('setup.roles.enLabel')}><input className={inputCls} dir="ltr" value={en} onChange={(e) => setEn(e.target.value)} /></Field>
      <button type="button" className={btnCls} disabled={!dirty || onError.busy} onClick={() => void onError.run(async () => { await api.putRole(role.id, { he, en }); await reload(); })}>{t('setup.save')}</button>
      {isLead ? <span className="min-h-11 content-center text-muted">{t('setup.roles.isLead')}</span>
        : <button type="button" className={btnCls} disabled={onError.busy} onClick={() => void onError.run(async () => { await api.deleteRole(role.id); await reload(); })}>{t('setup.remove')}</button>}
    </li>
  );
}

// ---------------------------------------------------------------- employees
export function EmployeesSection({ data, reload }: SectionProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const { editing, done, edit, finish } = useSavedList(reload);
  const roleLabel = (id: string) => data.business.roles.find((r) => r.id === id)?.label[lang] ?? id;
  const noRoles = data.business.roles.length === 0;
  return (
    <section className="space-y-4" aria-labelledby="employees-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="employees-title" className="font-display text-xl font-semibold">{t('setup.employees.title')}</h2>
        <span className="ms-auto"><SavedNote show={done !== null} deleted={done === 'deleted'} /></span>
        <button type="button" className={primaryBtnCls} onClick={() => edit('new')} disabled={noRoles || editing === 'new'}>{t('setup.employees.add')}</button>
      </div>
      {noRoles && <p className="text-muted">{t('setup.employees.noRoles')}</p>}
      {editing === 'new' && <EmployeeForm data={data} onDone={(d) => finish(d ? 'deleted' : 'new')} onCancel={() => edit(null)} />}
      {data.employees.length === 0 && editing !== 'new' && <p className="text-muted">{t('setup.employees.empty')}</p>}
      <ul className="space-y-3">
        {data.employees.map((e) => (
          <li key={e.id} className="rounded-md border border-ink/30 bg-surface p-3">
            {editing === e.id ? (
              <EmployeeForm data={data} initial={e} onDone={(d) => finish(d ? 'deleted' : e.id)} onCancel={() => edit(null)} />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">{e.name}{!e.active && <span className="ms-2 text-sm font-normal text-muted">{t('setup.employees.inactive')}</span>}</p>
                  <p className="text-sm text-muted">{e.roles.map(roleLabel).join(', ')} · FTE <bdi>{e.fte}</bdi> · {t('setup.employees.age', { age: ageOn(e.birthDate, todayIso()) })}</p>
                </div>
                <span className="flex items-center gap-3">{done === e.id && <SavedRow />}<button type="button" className={btnCls} onClick={() => edit(e.id)}>{t('setup.edit')}</button></span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function EmployeeForm({ data, initial, onDone, onCancel }: { data: SetupData; initial?: Employee; onDone: (deleted?: boolean) => Promise<void>; onCancel: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const [name, setName] = useState(initial?.name ?? '');
  const [roles, setRoles] = useState<string[]>(initial?.roles ?? []);
  const [fte, setFte] = useState(String(initial?.fte ?? 1));
  const [birthDate, setBirthDate] = useState(initial?.birthDate ?? '');
  const [compulsory, setCompulsory] = useState(initial?.compulsoryEducation ?? false);
  const [maxWeekH, setMaxWeekH] = useState(initial?.maxWeekH === undefined ? '' : String(initial.maxWeekH));
  const [active, setActive] = useState(initial?.active ?? true);
  const [tip, setTip] = useState(false);
  const act = useAction();
  const bad = (f: string) => act.error?.fields.has(f) ?? false;

  // The tooltip numbers come from the rule set (Y12 when the flag is on, Y5 when off), never from copy.
  const night = (id: string) => data.ruleSet.rules.find((r) => r.id === id)?.params ?? {};
  const tipParams = { ageFrom: Number(night('Y12').ageFrom ?? 0), ageTo: Number(night('Y12').ageBelow ?? 1) - 1, onFrom: String(night('Y12').nightFrom ?? ''), onTo: String(night('Y12').nightTo ?? ''), offFrom: String(night('Y5').nightFrom ?? ''), offTo: String(night('Y5').nightTo ?? '') };

  const toggleRole = (id: string) => setRoles((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const body = (): EmployeeBody => ({ name, roles, fte: Number(fte), birthDate, compulsoryEducation: compulsory, ...(maxWeekH ? { maxWeekH: Number(maxWeekH) } : {}), active });
  const save = () => act.run(async () => { if (initial) await api.putEmployee(initial.id, body()); else await api.addEmployee(body()); await onDone(); });

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }} aria-label={initial?.name ?? t('setup.employees.add')}>
      <ErrorSummary error={act.error} />
      <Field label={t('setup.employees.name')} error={bad('name')}><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></Field>
      <fieldset className="space-y-1" aria-invalid={bad('roles')}>
        <legend className="font-semibold">{t('setup.employees.roles')}</legend>
        <div className="flex flex-wrap gap-x-5">
          {data.business.roles.map((r) => (
            <label key={r.id} className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-5" checked={roles.includes(r.id)} onChange={() => toggleRole(r.id)} />{r.label[lang]}</label>
          ))}
        </div>
        {bad('roles') && <span role="alert" className="block text-sm text-danger">{t('setup.invalidField')}</span>}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('setup.employees.fte')} hint={t('setup.employees.fteHelp')} error={bad('fte')}><input className={inputCls} dir="ltr" type="number" min="0.1" max="1" step="0.05" value={fte} onChange={(e) => setFte(e.target.value)} required /></Field>
        <Field label={t('setup.employees.birthDate')} error={bad('birthDate')}><input className={inputCls} dir="ltr" type="date" value={birthDate} max={todayIso()} onChange={(e) => setBirthDate(e.target.value)} required /></Field>
      </div>
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" className="size-5" checked={compulsory} onChange={(e) => setCompulsory(e.target.checked)} aria-describedby="edu-hint" />{t('law.compulsoryEducationLabel')}</label>
          <button type="button" className="min-h-11 min-w-11 rounded-full border border-ink/40 bg-surface font-semibold" aria-expanded={tip} aria-controls="edu-hint" aria-label={t('setup.employees.whatIsThis')} onClick={() => setTip((v) => !v)}>?</button>
        </div>
        <p id="edu-hint" role="note" hidden={!tip} className="rounded-md border border-ink/40 px-3 py-2"><LawText ruleSet={data.ruleSet} k="compulsoryEducationHint" params={tipParams} /></p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
        <Field label={t('setup.employees.maxWeekH')} error={bad('maxWeekH')}><input className={inputCls} dir="ltr" type="number" min="1" max="72" value={maxWeekH} onChange={(e) => setMaxWeekH(e.target.value)} /></Field>
        <label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" className="size-5" checked={active} onChange={(e) => setActive(e.target.checked)} />{t('setup.employees.active')}</label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={primaryBtnCls} disabled={act.busy}>{t('setup.save')}</button>
        <button type="button" className={btnCls} onClick={onCancel}>{t('setup.cancel')}</button>
        {initial && <button type="button" className={`${btnCls} ms-auto`} disabled={act.busy} onClick={() => { if (window.confirm(t('setup.employees.confirmDelete'))) void act.run(async () => { await api.deleteEmployee(initial.id); await onDone(true); }); }}>{t('setup.remove')}</button>}
      </div>
    </form>
  );
}
