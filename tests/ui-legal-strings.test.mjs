// Every legal statement in the UI must map to a rule id in the rule set, and cite from it (the project owner, 2026-12-04).
// Today the UI is the static mockups (design-system/shift-scheduler/mockups); when apps/web exists, point
// STRINGS_FILES / HTML_FILES at its i18n resources and pages. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('..', import.meta.url));
const MOCKUPS = `${root}design-system/shift-scheduler/mockups/`;
const ruleSet = JSON.parse(readFileSync(`${root}packages/shared/rules/il-v1.json`, 'utf8'));
const ruleIds = new Set(ruleSet.rules.map((r) => r.id));

function loadStrings() {
  const window = {};
  vm.runInNewContext(readFileSync(`${MOCKUPS}strings.js`, 'utf8'), { window, fetch: () => {} });
  return window;
}
const W = loadStrings();
const { ui, law } = W.STRINGS;

// Words that make a string a legal claim. Day names are exempt (Saturday is not a legal statement).
const LEGAL_TERMS = /חוק|היתר|קטינ|נוער|מנוחה|לילה|חינוך חובה|תקרת|הפר|\blaws?\b|legal|permit|minors?\b|night|weekly rest|rest day|compulsory|violation|hours cap/i;
// A section reference we have not verified must never reach the UI (no "ס' 24", "סעיף", "s. 24", "section 24").
const SECTION_REF = /ס['׳]\s*\d|סעיף|\bs\.\s*\d|\bsection\s*\d/i;

test('every law string names rule ids that exist in the rule set', () => {
  for (const [key, entry] of Object.entries(law)) {
    assert.ok(Array.isArray(entry.rules) && entry.rules.length > 0, `${key}: no rule ids`);
    for (const id of entry.rules) assert.ok(id === '*' || ruleIds.has(id), `${key}: unknown rule id ${id}`);
    assert.ok(entry.he && entry.en, `${key}: needs he and en`);
  }
});

test('no legal wording outside the law section', () => {
  for (const [lang, dict] of Object.entries(ui)) {
    for (const [key, value] of Object.entries(dict)) {
      if (key === 'days' || key === 'dates') continue;
      assert.doesNotMatch(String(value), LEGAL_TERMS, `ui.${lang}.${key} reads as a legal claim; move it under law with a rule id`);
    }
  }
});

test('no section numbers anywhere in UI copy or pages', () => {
  const all = [...Object.values(ui).flatMap((d) => Object.values(d)), ...Object.values(law).flatMap((e) => [e.he, e.en])];
  for (const s of all.flat()) assert.doesNotMatch(String(s), SECTION_REF, `section reference in UI copy: ${s}`);
  for (const f of readdirSync(MOCKUPS).filter((n) => n.endsWith('.html'))) {
    assert.doesNotMatch(readFileSync(MOCKUPS + f, 'utf8'), SECTION_REF, `${f}: section reference`);
  }
});

test('pages hard-code no legal text and only reference existing law keys', () => {
  for (const f of readdirSync(MOCKUPS).filter((n) => n.endsWith('.html'))) {
    const html = readFileSync(MOCKUPS + f, 'utf8');
    const text = html.replace(/<!--[\s\S]*?-->|<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ');
    assert.doesNotMatch(text, LEGAL_TERMS, `${f}: legal text typed into the page`);
    for (const [, key] of html.matchAll(/data-(?:law|cite)="([^"]+)"/g)) assert.ok(law[key], `${f}: unknown law key ${key}`);
  }
});

test('every law string renders a citation from the rule set', () => {
  for (const [key, entry] of Object.entries(law)) {
    for (const lang of ['he', 'en']) {
      const html = W.citeRules(ruleSet, entry.rules, lang);
      for (const id of entry.rules.filter((x) => x !== '*')) assert.match(html, new RegExp(`<bdi>${id}</bdi>`), `${key}/${lang}: rule id not shown`);
    }
  }
});

test('Dana (16-18, compulsory education) uses the 20:00 night window (Y12), not 22:00 (Y5)', () => {
  const y12 = ruleSet.rules.find((r) => r.id === 'Y12');
  assert.equal(y12.params.nightFrom, '20:00');
  for (const key of ['danaNight', 'blockedNight']) {
    assert.equal(JSON.stringify(law[key].rules), '["Y12"]');
    for (const lang of ['he', 'en']) assert.match(law[key][lang], /20:00/);
  }
});
