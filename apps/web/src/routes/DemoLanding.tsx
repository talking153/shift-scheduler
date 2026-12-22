import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { RuleSet } from '@shift-scheduler/shared';
import '../board/board.css';
import { Check, Cup, KindIcon, RoleIcon, roleSign, Swap } from '../board/icons';
import { LangToggle } from '../demo/DemoBar';
import { fairnessRelation } from '../fairnessCopy';
import { api, ApiFailure } from '../setup/api';
import { dayName, Disclaimer, LawText, toHHMM } from '../setup/ui';
import { Tally } from '../ui/Tally';
import './landing.css';
import preview from './landingPreview.json'; // the solver's real schedule for the demo café, kept true by test/landing.test.ts

// The public entry (E06, UJ-3): no login. One action creates the visitor's private demo café (or reuses the live one)
// and opens the board, which builds the first schedule on arrival. The solver never loads here (AD-15).
export function DemoLanding() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const go = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const build = async () => {
    setBusy(true); setError(null);
    try { await api.loadDemo(); go('/manager/week?build=1'); }
    catch (e) { setError(t(`errors.${e instanceof ApiFailure ? e.code : 'INTERNAL'}`)); setBusy(false); }
  };
  const labels = preview.labels as Record<string, { he: string; en: string }>;
  const role = (id: string) => preview.roles.find((r) => r.id === id)!.label[lang];
  const ruleSet = preview.ruleSet as unknown as RuleSet;
  const today = new Date().getDay();
  const from = Math.min(Math.max(today - 1, 0), 3); // four days, the visitor's today among them
  const { why, weeks } = preview;
  // The strip opens where today is in view, on any day of the week and any width.
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = strip.current!, day = box.children[today - from]!;
    const b = box.getBoundingClientRect(), d = day.getBoundingClientRect();
    if (d.left < b.left || d.right > b.right) box.scrollBy({ left: document.documentElement.dir === 'rtl' ? d.right - b.right + 16 : d.left - b.left - 16, behavior: 'instant' });
  }, [today, from]);
  return (
    <main className="land">
      <header className="bar"><span className="brand"><Cup size={24} />{t('landing.product')}</span><span className="push"><LangToggle /></span></header>
      <div className="rail" aria-hidden="true" />
      <div className="hang">
        <section className="hero torn">
          <h1>{t('landing.headline')}</h1>
          <p className="lede">{t('landing.lede', { people: preview.people, roles: preview.seats.total })}</p>
          <button type="button" className="cta" disabled={busy} onClick={() => void build()} data-testid="build">{t('landing.build')}</button>
          {error && <p role="alert" className="mt-3 font-semibold text-danger" data-testid="landing-error">{error}</p>}
          <p className="mt-3 text-sm text-muted">{t('landing.private')}</p>
          <dl className="sum" aria-label={t('landing.sumLabel')}>
            <div><dt>{t('landing.sumFilled')}</dt><dd className="num">{preview.seats.filled}/{preview.seats.total}</dd></div>
            <div><dt>{t('landing.sumPeople')}</dt><dd>{preview.people}</dd></div>
            <div><dt>{t('landing.sumTime')}</dt><dd>{t('landing.sumSeconds')}</dd></div>
          </dl>
        </section>
        <div className="rail second" aria-hidden="true" />
        <div ref={strip} className="strip" role="group" tabIndex={0} aria-label={t('landing.preview')} data-testid="preview">
          {[0, 1, 2, 3].map((i) => from + i).map((d) => (
            <section key={d} className="bon torn" data-day={d === today ? 'today' : undefined}>
              <header><h2><span>{d === today ? t('board.today', { day: dayName(d, lang).replace(/^יום /, '') }) : dayName(d, lang).replace(/^יום /, '')}</span></h2></header>
              {preview.days[d]!.map((s) => (
                <div key={s.template} className="shift">
                  <h3><span><KindIcon kind={s.kind as 'morning'} size={16} />{labels[s.template!]![lang]}</span><time>{toHHMM(s.start)}–{toHHMM(s.end)}</time></h3>
                  <ul>{s.people.map(([r, name]) => { const sign = roleSign(r!, preview.leadRole); return <li key={`${r}${name}`} className={`seat r-${sign}`}><span className="grip"><span className="mk" title={role(r!)}><RoleIcon sign={sign} /></span><span className="nm">{name}</span></span><span className="rl">{role(r!)}</span></li>; })}</ul>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>

      <div className="proofs">
        <section>
          <h2>{t('landing.rulesTitle', { n: preview.rulesCount })}</h2>
          <p>{t('landing.rulesBody')}</p>
          <ul className="slip rules">{ruleSet.rules.map((r) => <li key={r.id}><LawText ruleSet={ruleSet} k={`rule.${r.id}`} params={r.params as Record<string, number>} className="cited" /></li>)}</ul>
        </section>
        <section>
          <h2>{t('landing.fairTitle')}</h2>
          <p>{t('landing.fairBody', { weeks })}</p>
          <div className="slip">
            <h3>{t('landing.fairLabel', { weeks })}</h3>
            <ul className="fair">{preview.closings.map((l) => { const rel = fairnessRelation(l.deviation); return <li key={l.name}><span>{l.name}</span><Tally n={l.worked} label={String(l.worked)} /><span className="text-sm text-muted">{rel.kind === 'about' ? t('board.fairness.about') : t(`board.fairness.${rel.kind}`, { count: rel.count })}</span></li>; })}</ul>
          </div>
        </section>
        <section>
          <h2>{t('landing.whyTitle')}</h2>
          <p>{t('landing.whyBody')}</p>
          <div className="slip">
            <h3>{t('landing.whyAt', { name: why.name, shift: `${dayName(why.day, lang)} ${labels[why.template]![lang]}` })}</h3>
            <ul className="mt-1 space-y-1">
              {why.reasons.map((r) => <li key={r} className="flex gap-2"><Check size={17} className="mt-1 text-success" />{r === 'RULES_OK' ? t('law.rulesOk') : t(`board.why.${r}`, { role: role(why.role) })}</li>)}
              <li className="flex gap-2"><Swap size={17} className="mt-1" />{t('board.why.canSwap', { names: why.swap })}</li>
            </ul>
          </div>
        </section>
      </div>
      <footer className="end"><Disclaimer /></footer>
    </main>
  );
}
