// UI strings for the static mockups (stand-in for the i18next resources).
// RULE: any string that states or implies a labor-law rule lives under `law` and names the rule id(s) it relies on
// (packages/shared/rules/il-v1.json). '*' = a statement about the whole rule set (summary, disclaimer).
// Citations are rendered from the rule set (rule id + source label + confidence), never typed here.
// Time ranges inside Hebrew text are wrapped in U+2068/U+2069 (bidi isolates, invisible) so "20:00–08:00" never flips.
// No law section numbers in UI copy. Enforced by test/ui-legal-strings.test.mjs.
window.STRINGS = {
  ui: {
    he: {
      ribbon: 'דמו: הנתונים נמחקים אחרי 24 שעות', reset: 'התחל מחדש', cafe: 'קפה לימונית', weekTitle: '6–12 בדצמבר',
      prev: 'שבוע קודם', next: 'שבוע הבא', publish: 'פרסם לעובדים', solve: 'שבץ אוטומטית', improved: 'נמצא סידור משופר',
      filled: '40 מתוך 41 משבצות מאוישות', morning: 'בוקר', afternoon: 'צהריים', closing: 'סגירה', lead: 'אחראי/ת',
      missing: 'חסר עובד/ת', why: 'למה?', whyTitle: 'למה דנה כאן?', pref: 'ביקשה משמרות צהריים',
      rule: 'כלל', source: 'מקור', verified: 'מאומת', 'single-source': 'מקור יחיד', unverified: 'לא מאומת', disputed: 'במחלוקת',
      hello: 'היי דנה', sub: 'סמני מתי את יכולה לעבוד בשבוע 6–12 בדצמבר. אפשר לשנות עד שהסידור מתפרסם.', deadline: 'נא לשלוח עד חמישי 18:00',
      can: 'יכולה', prefer: 'מעדיפה', no: 'לא', saved: 'נשמר אוטומטית', send: 'שליחה למנהלת',
      days: ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'], dates: ['6.12', '7.12', '8.12', '9.12', '10.12', '11.12', '12.12'],
    },
    en: {
      ribbon: 'Demo: data is deleted after 24 hours', reset: 'Start over', cafe: 'Café Limonit', weekTitle: 'Dec 6–12',
      prev: 'Previous week', next: 'Next week', publish: 'Publish to staff', solve: 'Auto-schedule', improved: 'Found an improved schedule',
      filled: '40 of 41 slots filled', morning: 'Morning', afternoon: 'Afternoon', closing: 'Closing', lead: 'Lead',
      missing: 'Unfilled', why: 'Why?', whyTitle: 'Why is Dana here?', pref: 'Asked for afternoon shifts',
      rule: 'Rule', source: 'Source', verified: 'verified', 'single-source': 'single source', unverified: 'unverified', disputed: 'disputed',
      hello: 'Hi Dana', sub: 'Mark when you can work, Dec 6–12. You can change this until the schedule is published.', deadline: 'Please send by Thursday 18:00',
      can: 'Can', prefer: 'Prefer', no: 'No', saved: 'Saved automatically', send: 'Send to manager',
      days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], dates: ['12/6', '12/7', '12/8', '12/9', '12/10', '12/11', '12/12'],
    },
  },
  law: {
    permitBanner: { rules: ['A2P', 'Y7'], he: 'העסק מוגדר כפועל בשבת. עבודה במנוחה השבועית דורשת היתר; היקף ההיתר לא אומת. רק עובדים בגירים, קטינים לעולם לא.', en: 'This business is set to operate on the weekly rest day. That requires a permit; the permit scope is unverified. Adults only, never minors.' },
    noViolations: { rules: ['*'], he: 'אין הפרות של כללי העבודה', en: 'No labor-rule violations' },
    danaNight: { rules: ['Y12'], he: 'קטינה בחינוך חובה: לא משובצת בשעות ⁨20:00–08:00⁩', en: 'Minor in compulsory education: not scheduled ⁨20:00–08:00⁩' },
    blockedNight: { rules: ['Y12'], he: 'לא ניתן לשבץ: חלון לילה לקטינים בחינוך חובה (⁨20:00–08:00⁩)', en: "Can't be scheduled: night window for minors in compulsory education (⁨20:00–08:00⁩)" },
    blockedRestDay: { rules: ['Y7', 'Y11'], he: 'לא ניתן לשבץ: מנוחה שבועית לקטינים', en: "Can't be scheduled: weekly rest for minors" },
    hoursCap: { rules: ['Y2'], he: 'סה"כ 14 שעות השבוע, מתחת לתקרת השעות לקטינים', en: "14 h this week, under the minors' hours cap" },
    disclaimer: { rules: ['*'], he: 'ברירות מחדל לפי מקורות ציבוריים, לא ייעוץ משפטי.', en: 'Defaults based on public sources, not legal advice.' },
  },
};

// Renders "Rule Y12 · unverified · Source: <label>" with links, from the rule set.
window.citeRules = function (ruleSet, ids, lang) {
  const t = window.STRINGS.ui[lang];
  return ids.filter((id) => id !== '*').map((id) => {
    const r = ruleSet.rules.find((x) => x.id === id);
    if (!r) throw new Error(`unknown rule id ${id}`);
    const src = r.sources.map((k) => `<a href="${ruleSet.sources[k].url}">${ruleSet.sources[k].label[lang]}</a>`).join(', ');
    return `${t.rule} <bdi>${id}</bdi> · ${t[r.confidence]} · ${t.source}: ${src}`;
  }).join('<br>');
};
window.loadRuleSet = () => fetch('../../../packages/shared/rules/il-v1.json').then((r) => r.json());
