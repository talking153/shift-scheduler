// E06 R7: translation coverage. Fails on a key missing in one language, an empty or mismatched string, a t('key') that
// does not exist, an API error or reason code without text, and on user-facing text written straight into the markup.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { API_ERROR_CODES, ASSIGNMENT_REASON_CODES, FIX_CODES, UNFILLED_SUMMARY_CODES } from '@shift-scheduler/shared';
import en from '../src/i18n/en.json';
import he from '../src/i18n/he.json';

const PLURAL = /_(zero|one|two|few|many|other)$/;
const flat = (o: object, p = ''): [string, string][] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [[`${p}${k}`, String(v)] as [string, string]]));
const base = (k: string) => k.replace(PLURAL, '');
const vars = (s: string) => [...new Set([...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!))].sort();
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(dir + n).isDirectory() ? walk(`${dir}${n}/`) : [dir + n]));
const src = new URL('../src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const files = walk(src).filter((f) => /\.tsx?$/.test(f));
const heKeys = new Set(flat(he).map(([k]) => k));
const enKeys = new Set(flat(en).map(([k]) => k));
const has = (set: Set<string>, key: string) => set.has(key) || [...set].some((k) => base(k) === key);

// Plural forms are language-specific (he has one/two/other, en one/other): compare the base keys and their variables.
export function parity(a: object, b: object): string[] {
  const out: string[] = [];
  const A = new Map<string, Set<string>>(); const B = new Map<string, Set<string>>();
  for (const [m, o] of [[A, a], [B, b]] as const) for (const [k, v] of flat(o)) { const s = m.get(base(k)) ?? new Set<string>(); vars(v).forEach((x) => s.add(x)); m.set(base(k), s); }
  for (const k of A.keys()) if (!B.has(k)) out.push(`missing in en: ${k}`);
  for (const k of B.keys()) if (!A.has(k)) out.push(`missing in he: ${k}`);
  for (const [k, s] of A) if (B.has(k) && [...s].sort().join() !== [...B.get(k)!].sort().join()) out.push(`variables differ: ${k} (he {${[...s]}} / en {${[...B.get(k)!]}})`);
  return out;
}

describe('i18n coverage', () => {
  it('he and en have the same keys and the same interpolation variables', () => {
    expect(parity(he, en)).toEqual([]);
  });

  it('no empty strings', () => {
    for (const [lang, d] of [['he', he], ['en', en]] as const) for (const [k, v] of flat(d)) expect(v.trim(), `${lang}: ${k} is empty`).not.toBe('');
  });

  it('the parity check catches a missing key, an extra variable and an empty value', () => {
    expect(parity({ a: { b: 'x' } }, { a: {} })).toEqual(['missing in en: a.b']);
    expect(parity({ a: 'x {{n}}' }, { a: 'y' })).toEqual(['variables differ: a (he {n} / en {})']);
    expect(parity({ a_one: 'x', a_other: 'y' }, { a_other: 'y' })).toEqual([]);
  });

  it('every t(\'key\') in the source exists in both languages; dynamic keys have a populated subtree', () => {
    const missing: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/\b(?:t|i18n\.t)\(\s*(['"`])((?:(?!\1)[^\\])*)\1/g)) {
        const key = m[2]!;
        if (key.includes('${')) {
          const prefix = key.slice(0, key.indexOf('${'));
          for (const [lang, set] of [['he', heKeys], ['en', enKeys]] as const) if (![...set].some((k) => k.startsWith(prefix))) missing.push(`${lang}: no keys under ${prefix} (${f.slice(src.length)})`);
        } else {
          for (const [lang, set] of [['he', heKeys], ['en', enKeys]] as const) if (!has(set, key)) missing.push(`${lang}: ${key} (${f.slice(src.length)})`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('every API error code and engine reason code has text in both languages', () => {
    const gaps: string[] = [];
    const need = (ns: string, codes: readonly string[]) => { for (const c of codes) for (const [lang, d] of [['he', he], ['en', en]] as const) if (!flat(d).some(([k]) => k === `${ns}.${c}`)) gaps.push(`${lang}: ${ns}.${c}`); };
    need('errors', API_ERROR_CODES);
    need('board.fix', FIX_CODES);
    need('board.why', ASSIGNMENT_REASON_CODES.filter((c) => c !== 'RULES_OK')); // RULES_OK is the absence of a violation: no line of its own
    expect(UNFILLED_SUMMARY_CODES).toEqual(['ONLY_K_OF_N_AVAILABLE']); // rendered by board.unfilled.summary
    expect(gaps).toEqual([]);
  });
});

// ---- hardcoded UI strings -------------------------------------------------------------------------------------------
const LETTER = /[A-Za-zא-ת]/;
/** Literal JSX text and literal values of user-facing attributes, outside t(). Comments and code strings are not UI. */
export function hardcoded(code: string): string[] {
  const noComments = code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  const out: string[] = [];
  for (const m of noComments.matchAll(/(?<!=)>([^<>{}=;&|()\[\]]*?)</g)) { // text between a tag's > and the next <
    const text = m[1]!.replace(/&\w+;/g, '').trim();
    if (/^[:?]|\s[?:]\s/.test(text)) continue; // `</a> : x ? <b>`: code between two elements of a ternary, not text
    if (LETTER.test(text) && !/^[\w\s.,:-]*\b(?:extends|keyof|typeof|string|number|boolean|unknown|void|null)\b/.test(text)) out.push(text);
  }
  for (const m of noComments.matchAll(/\b(aria-label|aria-description|title|placeholder|alt)=(?:"([^"]*)"|\{\s*['"`]([^'"`]*)['"`]\s*\})/g)) {
    const text = (m[2] ?? m[3] ?? '').trim();
    if (LETTER.test(text)) out.push(`${m[1]}="${text}"`);
  }
  return out;
}
// Text that is not translatable copy: none yet. Add `file: text` here only for brand names or symbols, with a reason.
const ALLOWED: string[] = [];

describe('no hardcoded UI strings', () => {
  it('JSX text and aria-label/title/placeholder/alt always go through t()', () => {
    const found: string[] = [];
    for (const f of files.filter((x) => x.endsWith('.tsx'))) for (const s of hardcoded(readFileSync(f, 'utf8'))) if (!ALLOWED.includes(`${f.slice(src.length)}: ${s}`)) found.push(`${f.slice(src.length)}: ${s}`);
    expect(found).toEqual([]);
  });

  it('the detector flags literal text and attributes, and ignores t() calls, expressions and comments', () => {
    expect(hardcoded('<p>Hello</p>')).toEqual(['Hello']);
    expect(hardcoded('<p>שלום</p>')).toEqual(['שלום']);
    expect(hardcoded('<button aria-label="Close">{t(\'x\')}</button>')).toEqual(['aria-label="Close"']);
    expect(hardcoded('<input placeholder={\'Name\'} />')).toEqual(['placeholder="Name"']);
    expect(hardcoded('<p>{t(\'a.b\')}</p> {/* Hello there */} // Hello again')).toEqual([]);
    expect(hardcoded('<span>{name}</span><b>•</b><i>—</i>')).toEqual([]);
    expect(hardcoded('const f = async (): Promise<void> => x; <p>{c ? <b>{t(\'a\')}</b> : d ? <i>{t(\'b\')}</i> : \'\'}</p>')).toEqual([]);
  });
});
