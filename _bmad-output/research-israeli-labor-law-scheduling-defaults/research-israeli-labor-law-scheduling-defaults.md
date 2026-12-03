---
title: 'domain research: Israeli labor-law defaults for shift scheduling (adults + minors)'
type: 'domain'
topic: 'Israeli labor-law defaults for shift scheduling (adults + minors)'
decision: 'Default values for configurable scheduling constraints, each cited from official sources'
source: 'run'
status: draft
preset: 'quick'
validation: 'high'
created: '2026-12-03'
updated: '2026-12-03'
---

# domain research: Israeli labor-law defaults for shift scheduling (adults + minors)

**Decision this research serves:** Default values for configurable scheduling constraints, each cited from official sources

_Sections are appended per the approved research plan; the executive summary is written last and placed here, first._

> **Status: PROPOSED — awaiting the project owner's review. Not to be used in the Brief, PRD or code until approved.**
> Every value is a configurable default, shown in the product as "default, not legal advice".

## Executive summary

Sources used: Kol Zchut (kolzchut.org.il) and the law text (Hebrew Wikisource transcription — not the official Reshumot/Nevo text). gov.il returned HTTP 403 to automated fetch, so **no value is gov.il-confirmed**. Most scheduling-relevant values are confirmed by two sources; three are single-source; two conflicts need a decision.

## Proposed defaults — adults (חוק שעות עבודה ומנוחה)

| # | Rule | Proposed default | Law ref | Sources | Confidence |
|---|---|---|---|---|---|
| A1 | Minimum rest between two working days | **8 h** | s.21 | [L1][K6] | high |
| A2 | Weekly rest | **36 consecutive h**, incl. Shabbat for Jewish employees (non-Jews: Fri/Sat/Sun as observed) | s.7 | [L1][K4] | high |
| A3 | Normal day, 5-day week (private sector) | 8.6 h ×4 + one 7.6 h day | extension order | [K2][K1] | medium-high |
| A4 | Day before weekly rest / holiday | max 7 h normal | s.2 | [L1][K2] | high |
| A5 | Night shift (≥2 h between 22:00–06:00) | normal length 7 h | s.2 + KZ | [L1][K3] | high (definition: medium-high) |
| A6 | Max per day incl. overtime | **12 h** | general overtime permit (s.11) | [K1] only | medium |
| A7 | Max overtime per week | **16 h** | general overtime permit | [K1] only | medium |
| A8 | Cafés/restaurants overtime per day | up to 4 h (since 12.01.2016) | general overtime permit | [K1] only | medium |
| A9 | Weekly hours (normal) | **CONFLICT** — 42 h (Kol Zchut, extension order) vs 45 h (statute s.3 text) | s.3 / extension order | [K2] vs [L1] | medium |
| A10 | Break | shift ≥6 h → ≥45 min incl. 30 continuous | s.20 | [L1]; [K5] partially conflicts (manual vs non-manual) | medium-high |
| A11 | Night-worker weekly cap | 58 h incl. overtime | permit | [K3][K2] | medium-high |
| A12 | Night shifts frequency | ≤1 week of nights in 2 (law says "factory" with shifts; café applicability unclear) | s.22 | [L1][K3] | high (applicability: low) |

## Proposed defaults — minors (חוק עבודת הנוער)

| # | Rule | Proposed default | Law ref | Sources | Confidence |
|---|---|---|---|---|---|
| Y1 | Age bands | ילד = under 16; צעיר = 16 to under 18 | s.1 | [L2][K7] | high |
| Y2 | Max hours | 8 h/day, 40 h/week; 16–18 up to 9 h/day in a 5-day workplace; **no overtime** | s.20 | [L2][K7][T1] | high |
| Y3 | Day before rest/holiday | max 7 h | s.20 | [L2][K7] | high |
| Y4 | Night work, under 16 | forbidden 20:00–08:00 | s.24 | [L2][T1] | high |
| Y5 | Night work, 16–18 | forbidden 22:00–06:00 | s.24 | [L2][T1] | medium-high (Wikisource flags a transcription error in s.24) |
| Y6 | School-vacation exception, 16–18 | until 01:00 if no school next day; employer arranges transport home after 23:00 | s.24 (amended 2023/24) | [L2][T1] | medium-high |
| Y7 | Weekly rest | 36 consecutive h incl. Shabbat/observed day — **no permit possible** | s.21 | [L2][K8] | high |
| Y8 | Break | same as adults (≥6 h → 45 min incl. 30 continuous) | s.22 | [L2][K9] | high |
| Y9 | Min age | 15 (14 in official vacations, light work) | s.2, 2A | [L2][T1] | medium-high |

## Decisions needed from the project owner

1. **A9 weekly hours:** default 42 h (private-sector practice per Kol Zchut) or 45 h (statute text)? Recommendation: 42, citing the extension order, marked "verify against the official order".
2. **A10 breaks:** model breaks at all in v1 (they are inside a shift, not between shifts), or display-only?
3. **A12 night-shift frequency:** include as a rule, or omit (applicability to cafés unclear)?
4. **Single-source values A6–A8:** accept as defaults with a "single source" note, or verify first via a browser on gov.il?
5. **Minors' rest between days:** no general rule found (14 h exists only as a night-permit condition, s.26). Apply the adult 8 h as the default for minors too, or leave unset?

## Not found / absences

- No general statutory rest-between-days for minors outside the night-permit condition.
- No explicit ban on minors working on Jewish holidays beyond weekly rest and the 7 h eve cap.
- No gov.il confirmation (403).

## Sources

| Key | Source | Page updated |
|---|---|---|
| L1 | https://he.wikisource.org/wiki/חוק_שעות_עבודה_ומנוחה (law text, community transcription) | 2026-11-24 |
| L2 | https://he.wikisource.org/wiki/חוק_עבודת_הנוער (law text, community transcription) | 2025-11-09 |
| K1 | https://www.kolzchut.org.il/he/שעות_נוספות | 2026-03-23 |
| K2 | https://www.kolzchut.org.il/he/יום_עבודה_ושבוע_עבודה | 2026-08-27 |
| K3 | https://www.kolzchut.org.il/he/עבודה_במשמרת_לילה | 2026-09-15 |
| K4 | https://www.kolzchut.org.il/he/מנוחה_שבועית | 2025-03-02 |
| K5 | https://www.kolzchut.org.il/he/הפסקות_בעבודה | 2025-12-09 |
| K6 | https://www.kolzchut.org.il/he/הפסקה_בין_יום_עבודה_למשנהו | 2025-12-10 |
| K7 | https://www.kolzchut.org.il/he/יום_עבודה_ושעות_עבודה_לנוער | 2026-06-22 |
| K8 | https://www.kolzchut.org.il/he/מנוחה_שבועית_לנוער_עובד | 2026-06-22 |
| K9 | https://www.kolzchut.org.il/he/הפסקות_בעבודה_לנוער | 2026-06-23 |
| T1 | https://teen.kolzchut.org.il/he/זכות:שעות_עבודה_לבני_נוער | 2024-10-28 |

All accessed 2026-12-03. Full claim list: [digests/labor-law-r1-1.md](digests/labor-law-r1-1.md).
