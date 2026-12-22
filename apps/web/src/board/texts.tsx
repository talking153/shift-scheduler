// Text for engine codes (AD-5: the engine only returns codes and parameters; wording lives in i18n). A code that states a
// labour rule is rendered from `law.rule.<id>` with the rule set's own parameters and its citation (MASTER 8a).
import type { TFunction } from 'i18next';
import type { RuleSet } from '@shift-scheduler/shared';
import { dayName, LawText } from '../setup/ui';
import type { BoardView } from './view';

export interface Names { name(employeeId: string): string; nameOf(engineIndex: number): string; role(id: string): string; shift(key: string): string; label(key: string): string }

// Day names as they appear inside a shift's own name, in both languages ("Saturday morning", "שבת בוקר", "בוקר בשבת").
const IN_NAME = [0, 1, 2, 3, 4, 5, 6].map((d) => new RegExp(`(?<!\\p{L})(?:${dayName(d, 'en')}|[בהול]?${dayName(d, 'he').replace(/^יום /, '')})(?!\\p{L})`, 'iu'));

/** A shift's name with its day, said once: the day is added unless the name already says that day (and no other day). */
function withDay(label: string, day: number, lang: 'he' | 'en'): string {
  const said = IN_NAME.flatMap((re, d) => (re.test(label) ? [d] : []));
  return said.length === 1 && said[0] === day ? label : `${dayName(day, lang)} ${label}`;
}

export function namesFor(view: BoardView, roles: { id: string; label: { he: string; en: string } }[], lang: 'he' | 'en', templates: { id: string; label: { he: string; en: string } }[]): Names {
  const byKey = new Map(view.inst.employees.map((e) => [e.key, e.name]));
  return {
    name: (id) => byKey.get(id) ?? id,
    nameOf: (i) => view.inst.employees[i]?.name ?? '?',
    role: (id) => roles.find((r) => r.id === id)?.label[lang] ?? id,
    label: (key) => { const t = key.split(':')[1] ?? ''; return templates.find((x) => x.id === t)?.label[lang] ?? t; },
    shift: (key) => withDay(templates.find((x) => x.id === (key.split(':')[1] ?? ''))?.label[lang] ?? key, Number(key.split(':')[0]), lang),
  };
}

const LEGAL = /^(A\d+P?|Y\d+)$/;
/** One code as a line: the rule's statement and citation when it is a labour rule, a plain sentence otherwise. */
export function CodeLine({ t, ruleSet, kind, code, rule, params }: { t: TFunction; ruleSet: RuleSet; kind: 'violation' | 'block'; code: string; rule?: string | undefined; params?: Record<string, string | number> }) {
  if (rule && LEGAL.test(rule)) {
    const r = ruleSet.rules.find((x) => x.id === rule);
    if (r) return <LawText ruleSet={ruleSet} k={`rule.${rule}`} params={r.params as Record<string, string | number>} />;
  }
  const key = rule === 'CONTRACT' && code === 'HOURS_CAP' ? 'HOURS_CAP_CONTRACT' : code;
  return <span>{t(`board.${kind}.${key}`, { defaultValue: t(`board.${kind}.OTHER`), ...params })}</span>;
}

/** The same line as plain text (for a confirm dialog): a labour rule's own statement, or the plain sentence. */
export function codeText(t: TFunction, ruleSet: RuleSet, kind: 'violation' | 'block', code: string, rule?: string): string {
  const r = rule && LEGAL.test(rule) ? ruleSet.rules.find((x) => x.id === rule) : undefined;
  if (r) return t(`law.rule.${rule}`, r.params as Record<string, string | number>);
  return t(`board.${kind}.${rule === 'CONTRACT' && code === 'HOURS_CAP' ? 'HOURS_CAP_CONTRACT' : code}`, { defaultValue: t(`board.${kind}.OTHER`) });
}
