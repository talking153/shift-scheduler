// Web UI copy rules (MASTER 8a, AD-12), applied to apps/web as the mockup test does for the static mockups:
// every legal line lives under `law.*`, names rule ids that exist, takes its numbers from the rule's own params,
// and no section number or physical CSS direction reaches the UI. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const web = `${root}apps/web/src/`;
const ruleSet = JSON.parse(readFileSync(`${root}packages/shared/rules/il-v1.json`, 'utf8'));
const rules = new Map(ruleSet.rules.map((r) => [r.id, r]));
const lawRules = JSON.parse(readFileSync(`${web}i18n/lawRules.json`, 'utf8'));
const langs = { he: JSON.parse(readFileSync(`${web}i18n/he.json`, 'utf8')), en: JSON.parse(readFileSync(`${web}i18n/en.json`, 'utf8')) };

const LEGAL_TERMS = /חוק|היתר|קטינ|נוער|מנוחה|לילה|חינוך חובה|תקרת|הפר|\blaws?\b|legal|permit|minors?\b|night|weekly rest|rest day|compulsory|violation|hours cap/i;
const SECTION_REF = /ס['׳]\s*\d|סעיף|\bs\.\s*\d|\bsection\s*\d/i;
const PHYSICAL = /(^|[\s"'`:])-?(ml|mr|pl|pr|left|right)-(\d|\[|auto|px)|\btext-(left|right)\b|\bborder-[lr]\b|\brounded-[lr]\b|\b(float|clear)-(left|right)\b/;

const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [[`${p}${k}`, String(v)]]));
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(dir + n).isDirectory() ? walk(`${dir}${n}/`) : [dir + n]));

test('every law key names rule ids that exist; law.rule.<ID> is rule <ID>', () => {
  for (const [lang, dict] of Object.entries(langs)) {
    for (const [key] of flat(dict.law)) {
      const ids = key.startsWith('rule.') ? [key.split('.')[1]] : lawRules[key.replace(/_(one|other)$/, '')];
      assert.ok(Array.isArray(ids) && ids.length > 0, `${lang}: law.${key} has no rule ids (add it to i18n/lawRules.json)`);
      for (const id of ids) assert.ok(id === '*' || rules.has(id), `${lang}: law.${key}: unknown rule id ${id}`);
    }
  }
  for (const k of Object.keys(lawRules)) for (const lang of Object.keys(langs)) assert.ok(k in langs[lang].law, `${lang}: lawRules.json lists law.${k}, which has no string`);
});

test('every rule has a plain-language line in both languages, and its numbers come from the rule params', () => {
  for (const [lang, dict] of Object.entries(langs)) {
    for (const [id, rule] of rules) {
      const text = dict.law.rule[id];
      assert.ok(text, `${lang}: law.rule.${id} missing`);
      for (const [, name] of text.matchAll(/\{\{(\w+)\}\}/g)) assert.ok(name in rule.params, `${lang}: law.rule.${id} uses {{${name}}}, which is not a param of ${id}`);
      assert.doesNotMatch(text.replace(/\{\{\w+\}\}/g, ''), /\d/,`${lang}: law.rule.${id} types a number; use a {{param}} (the rule set is the source of truth)`);
    }
    assert.equal(Object.keys(dict.law.rule).length, rules.size, `${lang}: law.rule has an entry that is not in the rule set`);
  }
});

test('legal wording only under law.*; no section numbers anywhere in the web UI', () => {
  for (const [lang, dict] of Object.entries(langs)) {
    for (const ns of ['setup', 'errors', 'landing', 'employee', 'links']) {
      for (const [key, value] of flat(dict[ns])) assert.doesNotMatch(value, LEGAL_TERMS, `${lang}: ${ns}.${key} reads as a legal claim; move it under law with a rule id`);
    }
    for (const [key, value] of flat(dict)) assert.doesNotMatch(value, SECTION_REF, `${lang}: ${key} has a section reference`);
  }
  for (const f of walk(web).filter((n) => /\.(tsx?|json)$/.test(n))) assert.doesNotMatch(readFileSync(f, 'utf8'), SECTION_REF, `${f}: section reference`);
});

test('the disclaimer exists in both languages and the setup page renders it', () => {
  for (const dict of Object.values(langs)) assert.ok(dict.law.disclaimer);
  assert.match(readFileSync(`${web}routes/ManagerSetup.tsx`, 'utf8'), /<Disclaimer \/>/);
  assert.match(readFileSync(`${web}setup/ShiftSections.tsx`, 'utf8'), /<Disclaimer \/>/);
});

test('AD-12: logical CSS only (no ml-, mr-, pl-, pr-, left-, right-, text-left, text-right, border-l/r, rounded-l/r)', () => {
  for (const f of walk(web).filter((n) => /\.(tsx|css)$/.test(n))) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => assert.doesNotMatch(line, PHYSICAL, `${f}:${i + 1}: physical direction: ${line.trim()}`));
  }
});
