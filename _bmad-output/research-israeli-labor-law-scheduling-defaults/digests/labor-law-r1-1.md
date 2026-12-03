# Digest labor-law-r1-1: Israeli hours-of-work and youth-employment defaults

Run date / accessed: 2026-12-03. Sources limited to kolzchut.org.il (incl. teen.kolzchut.org.il), he.wikisource law text, gov.il.
gov.il pages returned HTTP 403 to the fetcher (youth-rights guide, overtime newsletter), so gov.il could NOT be used as a confirming source this run.
Wikisource law text is a community transcription ("for information only"); it is used here as "law text" but is not the official Reshumot/Nevo version.

Source keys:
- KZ-OT = https://www.kolzchut.org.il/he/שעות_נוספות (resolves to the "overtime limits" article) - updated 2026-03-23
- KZ-DAY = https://www.kolzchut.org.il/he/יום_עבודה_ושבוע_עבודה - updated 2026-08-27
- KZ-NIGHT = https://www.kolzchut.org.il/he/עבודה_במשמרת_לילה - updated 2026-09-15
- KZ-REST = https://www.kolzchut.org.il/he/מנוחה_שבועית - updated 2025-03-02
- KZ-BREAK = https://www.kolzchut.org.il/he/הפסקות_בעבודה - updated 2025-12-09
- KZ-BETWEEN = https://www.kolzchut.org.il/he/הפסקה_בין_יום_עבודה_למשנהו - updated 2025-12-10
- LAW-HWR = https://he.wikisource.org/wiki/חוק_שעות_עבודה_ומנוחה - page edited 2026-11-24; amendment list runs to 2018 (תשע"ח)
- KZ-Y-HRS = https://www.kolzchut.org.il/he/יום_עבודה_ושעות_עבודה_לנוער - updated 2026-06-22
- KZ-Y-REST = https://www.kolzchut.org.il/he/מנוחה_שבועית_לנוער_עובד - updated 2026-06-22
- KZ-Y-BREAK = https://www.kolzchut.org.il/he/הפסקות_בעבודה_לנוער - updated 2026-06-23
- KZT-Y = https://teen.kolzchut.org.il/he/זכות:שעות_עבודה_לבני_נוער - updated 2024-10-28
- LAW-YOUTH = https://he.wikisource.org/wiki/חוק_עבודת_הנוער - page edited 2025-11-09; latest amendment listed תשפ"ד (2023/24)

## Values table

| rule | value | applies to | law + section | source 1 | source 2 | page updated | confidence | notes/exceptions |
|---|---|---|---|---|---|---|---|---|
| Weekly hours (normal week) | 42 h (private sector) | adults | Extension order on shortening the work week (צו הרחבה), NOT the statute; statute s.3 still says 45 | KZ-DAY | single source for 42 (LAW-HWR s.3 shows 45, see conflict) | 2026-08-27 | medium | Public sector mostly 40 h from 01.09.2024 (KZ-DAY). Hotels: 8 h day / 40 h week (KZ-DAY). KZ-DAY gives no clear effective date for the 2018 reduction (mentions "April 2018" only for security sector and a Ministry directive of 10.06.2018). |
| Normal day, 5-day week | 4 days x 8.6 h (8:36) + 1 shortened day 7:36 (employer fixes which day) | adults, private sector | Extension order (via KZ-DAY); statute s.2 caps day at 8 h | KZ-DAY | KZ-OT (8.6 h / 7.6 h) | 2026-08-27 / 2026-03-23 | medium-high (two kolzchut pages, same publisher) | Public sector: 8 h/day. |
| Normal day, 6-day week | up to 8 h Sun-Thu, up to 7 h Friday | adults, private sector | HWR s.2 (8 h day, 7 h on eve of weekly rest) + extension order | KZ-DAY | LAW-HWR s.2 | 2026-08-27 / 2026-11-24 | high | Public sector 6-day: 7 h Sun-Thu, 5 h Fri (KZ-DAY). |
| Short day (eve of weekly rest / eve of holiday not worked) | max 7 h | adults | HWR s.2 | LAW-HWR s.2 | KZ-DAY | 2026-11-24 / 2026-08-27 | high | |
| Max hours per day incl. overtime | 12 h | adults | General overtime permit under HWR s.11 (dated 14.03.2018 / 19.03.2018 - kolzchut cites both dates) | KZ-OT | single source (gov.il 403) | 2026-03-23 | medium | Wartime temporary relaxations exist (KZ-OT; 2026 amendment of permit seen in search, not verified). |
| Max overtime per week | 16 h | adults | General overtime permit (HWR s.11) | KZ-OT | single source | 2026-03-23 | medium | |
| Overtime per day, cafés/restaurants/hotels | up to 4 overtime h per day (instead of 2), since 12.01.2016 | adults in בתי אוכל / בתי קפה / בתי מלון | General overtime permit (HWR s.11) | KZ-OT | single source (search snippet attributed same to Ministry of Labor; not fetched) | 2026-03-23 | medium | Directly relevant to café/restaurant tool. Still subject to 12 h/day cap and 16 h/week. |
| Night work definition | shift with at least 2 h between 22:00 and 06:00 | adults | HWR / Hours of Work regs (kolzchut does not cite section) | KZ-NIGHT | KZ-DAY | 2026-09-15 / 2026-08-27 | medium-high | Exact statutory definition text not retrieved from law text this run. |
| Night shift normal length | 7 h (8th hour onward = overtime) | adults | HWR s.2 ("לא יעלה יום עבודה על שבע שעות" for night work) | LAW-HWR s.2 | KZ-NIGHT | 2026-11-24 / 2026-09-15 | high | Sector exceptions by extension order: event halls 6 h, hotels 6:20 (kolzchut search snippets, not fetched). |
| Night worker weekly cap | 58 h incl. overtime (unless ministerial permit) | adults working nights | General overtime permit (via kolzchut) | KZ-NIGHT | KZ-DAY / KZ-OT | 2026-09-15 | medium-high | |
| Night-shift frequency | no more than 1 week of night shifts out of every 2 | adults, in workplaces running shifts ("factory" per law text) | HWR s.22 (deviation permits s.23) | LAW-HWR s.22 | KZ-NIGHT | 2026-11-24 / 2026-09-15 | high | Law text says "factory" (מפעל) running shifts; applicability to cafés unclear. |
| Weekly rest | at least 36 consecutive h | adults | HWR s.7 | LAW-HWR s.7 | KZ-REST | 2026-11-24 / 2025-03-02 | high | Minister may set shorter rest, min 25 consecutive h, by regulation for certain work (s.8). Work in rest needs permit (s.9, s.12); pay >=150%. |
| Weekly rest day | Jews: includes Shabbat. Non-Jews: Friday, Saturday or Sunday per the day they observe | adults | HWR s.7 | LAW-HWR s.7 | KZ-REST | 2026-11-24 / 2025-03-02 | high | Employee may refuse work on rest day/holiday (KZ-REST; law s.9c-9f religious objection provisions). |
| Minimum rest between workdays | at least 8 h | adults | HWR s.21 | LAW-HWR s.21 | KZ-BETWEEN | 2026-11-24 / 2025-12-10 | high | Women working night shift: 12 h (KZ-BETWEEN; Women's Employment Law, single source, exceptions apply). |
| Break during shift | workday >= 6 h: >= 45 min total incl. one continuous >= 30 min; eve of rest/holiday: >= 30 min; a single break max 3 h | adults | HWR s.20 (deviations s.23) | LAW-HWR s.20 | KZ-BREAK (partial conflict, see notes) | 2026-11-24 / 2025-12-09 | medium-high | KZ-BREAK says 6-h trigger applies to manual labor; non-manual workers only if >8 h (6-day week) or >9 h (5-day week). Break unpaid if employee free to leave; paid if required to stay. |
| Minor definitions | ילד = under 16; צעיר = 16 to under 18; נער = either | minors | Youth Employment Law s.1 | LAW-YOUTH s.1 | KZ-Y-HRS (uses "under 16" / "16-18") | 2025-11-09 / 2026-06-22 | high | |
| Minimum employment age | 15 (and not subject to compulsory education, or listed exceptions); 14+ in official school vacations, light work | minors | YEL s.2, s.2A | LAW-YOUTH | KZT-Y (under 16 only in vacations) | 2025-11-09 / 2024-10-28 | medium-high | |
| Max hours minors | 8 h/day, 40 h/week; age 16-18 up to 9 h/day where 5-day week (still 40/week) | minors | YEL s.20 | LAW-YOUTH s.20 | KZ-Y-HRS, KZT-Y | 2025-11-09 / 2026-06-22 | high | Overtime prohibited (KZ-Y-HRS, KZT-Y). |
| Short day minors | max 7 h on eve of weekly rest / holiday not worked | minors | YEL s.20 | LAW-YOUTH s.20 | KZ-Y-HRS | 2025-11-09 / 2026-06-22 | high | |
| Night work, under 16 | prohibited 20:00-08:00 | minors under 16 | YEL s.24 | LAW-YOUTH s.24 | KZT-Y | 2025-11-09 / 2024-10-28 | high | Under 16 may only work in vacations anyway (KZT-Y). |
| Night work, 16-18 | prohibited 22:00-06:00 | minors 16-18 (not subject to compulsory education per law text) | YEL s.24 | LAW-YOUTH s.24 | KZT-Y | 2025-11-09 / 2024-10-28 | medium-high | Wikisource text of this clause flagged as containing a drafting/transcription error - verify against official text. Also not during school hours. |
| Late-hour exception 16-18 (vacation) | may work until 01:00 during official school vacation if no school next day; if shift ends after 23:00 employer must take minor home / arrange transport | minors 16-18 | YEL s.24 (amended תשפ"ד) | LAW-YOUTH s.24 | KZT-Y | 2025-11-09 / 2024-10-28 | medium-high | Ministerial permits may allow up to 23:00 (shift workplaces, s.25) or 24:00 (KZT-Y). |
| Rest between workdays, minors | 14 h - only as a mandatory condition of a night-work permit | minors with night-work permit | YEL s.26 | LAW-YOUTH s.26 | single source | 2025-11-09 | medium | No general minors' between-day rest found (see absences). |
| Weekly rest minors | >= 36 consecutive h incl. Shabbat (Jews) / observed rest day (non-Jews); no permit possible | minors | YEL s.21 | LAW-YOUTH s.21 | KZ-Y-REST | 2025-11-09 / 2026-06-22 | high | Absolute ban - unlike adults, no permit (KZ-Y-REST). |
| Breaks minors | >= 6 h worked: >= 45 min incl. one continuous 30 min; eve of rest/holiday >= 30 min; single break max 3 h | minors | YEL s.22 | LAW-YOUTH s.22 | KZ-Y-BREAK | 2025-11-09 / 2026-06-23 | high | Unpaid unless required to stay at workplace. |

## Findings

- Statute caps workday at 8 h and week at 45 h (s.2, s.3) | https://he.wikisource.org/wiki/חוק_שעות_עבודה_ומנוחה | Hebrew Wikisource (law transcription) | edited 2026-11-24 | accessed 2026-12-03 | high | law
- Private-sector week is computed on 42 h basis via extension order; public sector mostly 40 h from 01.09.2024 | https://www.kolzchut.org.il/he/יום_עבודה_ושבוע_עבודה | Kol Zchut | 2026-08-27 | accessed 2026-12-03 | medium (single publisher; effective date of 2018 change not stated) | law (extension order)
- 5-day private week: 8.6 h x4 + one 7.6 h day; 6-day: 8 h + 7 h Friday | KZ-DAY; KZ-OT | Kol Zchut | 2026-08-27; 2026-03-23 | accessed 2026-12-03 | medium-high | law
- Eve of weekly rest / holiday and night work: day max 7 h | LAW-HWR s.2 | Wikisource | 2026-11-24 | accessed 2026-12-03 | high | law
- General overtime permit: max 12 h/day incl. overtime, max 16 overtime h/week | https://www.kolzchut.org.il/he/שעות_נוספות | Kol Zchut | 2026-03-23 | accessed 2026-12-03 | medium | law (ministerial permit)
- Cafés, restaurants, hotels: 4 overtime h on any day since 12.01.2016 | KZ-OT | Kol Zchut | 2026-03-23 | accessed 2026-12-03 | medium | law (permit)
- Statutory permitted overtime without permit: emergencies; shift work max +1 h/day with 3-week avg <= 45 h/week; inventory/pre-holiday max +4 h/day, 100/year | LAW-HWR s.10; KZ-OT | Wikisource; Kol Zchut | 2026-11-24; 2026-03-23 | accessed 2026-12-03 | high | law
- Night work = >= 2 h between 22:00-06:00; night shift full day = 7 h | https://www.kolzchut.org.il/he/עבודה_במשמרת_לילה | Kol Zchut | 2026-09-15 | accessed 2026-12-03 | medium-high | law
- Night worker week capped at 58 h incl. overtime | KZ-NIGHT; KZ-DAY | Kol Zchut | 2026-09-15 | accessed 2026-12-03 | medium-high | law (permit)
- No night shifts more than 1 week in 2 in shift workplaces | LAW-HWR s.22; KZ-NIGHT | Wikisource; Kol Zchut | accessed 2026-12-03 | high | law
- Weekly rest >= 36 consecutive h; Jews incl. Shabbat; non-Jews Fri/Sat/Sun as observed; min 25 h by regulation for certain work | LAW-HWR s.7-8; https://www.kolzchut.org.il/he/מנוחה_שבועית | Wikisource; Kol Zchut | 2026-11-24; 2025-03-02 | accessed 2026-12-03 | high | law
- Rest-day work requires ministerial permit; pay >= 150% | KZ-REST; LAW-HWR s.9, s.12 | Kol Zchut; Wikisource | accessed 2026-12-03 | high | law
- Minimum 8 h rest between workdays (adults, general law) | LAW-HWR s.21; https://www.kolzchut.org.il/he/הפסקה_בין_יום_עבודה_למשנהו | Wikisource; Kol Zchut | 2026-11-24; 2025-12-10 | accessed 2026-12-03 | high | law
- Women on night shift: >= 12 h rest between shifts (exceptions) | KZ-BETWEEN | Kol Zchut | 2025-12-10 | accessed 2026-12-03 | medium (single source, no section cited) | law
- Breaks: day >= 6 h -> >= 45 min incl. 30 min continuous; eve of rest -> 30 min; single break <= 3 h | LAW-HWR s.20 | Wikisource | 2026-11-24 | accessed 2026-12-03 | high | law
- Kol Zchut: 6-h break trigger for manual labor; non-manual only when >8 h (6-day) / >9 h (5-day); paid only if required to stay | https://www.kolzchut.org.il/he/הפסקות_בעבודה | Kol Zchut | 2025-12-09 | accessed 2026-12-03 | medium | law (interpretation)
- Minors: ילד <16, צעיר 16-18; min age 15 (14 in vacations, light work) | LAW-YOUTH s.1, 2, 2A | Wikisource | 2025-11-09 | accessed 2026-12-03 | high | law
- Minors: 8 h/day, 40 h/week, 9 h/day allowed for 16-18 in 5-day workplaces; 7 h on eve of rest/holiday; no overtime | LAW-YOUTH s.20; https://www.kolzchut.org.il/he/יום_עבודה_ושעות_עבודה_לנוער; KZT-Y | Wikisource; Kol Zchut | 2025-11-09; 2026-06-22 | accessed 2026-12-03 | high | law
- Minors night: under 16 barred 20:00-08:00; 16-18 barred 22:00-06:00; vacation until 01:00 if no school next day; transport home if ending after 23:00 | LAW-YOUTH s.24; https://teen.kolzchut.org.il/he/זכות:שעות_עבודה_לבני_נוער | Wikisource; Kol Zchut Teen | 2025-11-09; 2024-10-28 | accessed 2026-12-03 | medium-high | law
- Minors: permits up to 23:00 (shift workplaces) / 24:00; permit must guarantee >= 14 h rest between workdays | LAW-YOUTH s.25-26; KZT-Y | Wikisource; Kol Zchut Teen | accessed 2026-12-03 | medium | law
- Minors weekly rest >= 36 consecutive h incl. Shabbat/observed day; no permit possible | LAW-YOUTH s.21; https://www.kolzchut.org.il/he/מנוחה_שבועית_לנוער_עובד | Wikisource; Kol Zchut | 2026-06-22 | accessed 2026-12-03 | high | law
- Minors breaks: >= 6 h -> 45 min incl. 30 continuous; eve 30 min; max 3 h | LAW-YOUTH s.22; https://www.kolzchut.org.il/he/הפסקות_בעבודה_לנוער | Wikisource; Kol Zchut | 2026-06-23 | accessed 2026-12-03 | high | law

### Conflicts (reported, not averaged)
1. Weekly hours: statute text s.3 = 45 h; Kol Zchut = 42 h (private) via extension order, 40 h (most public bodies) since 01.09.2024. Kol Zchut caveats this is an interpretation "unless a contrary ruling is issued". Use 42 as default for a private café, cite extension order.
2. Breaks: law text s.20 sets the 6-h trigger without distinction; Kol Zchut distinguishes manual (6 h) vs non-manual (>8/9 h). Café/restaurant floor work is plausibly manual, but that is an inference, not a source finding.
3. General overtime permit date: Kol Zchut cites both 14.03.2018 and 19.03.2018.
4. Minors' vacation late hour: law text and Kol Zchut Teen say 01:00; an older search snippet (edu.gov.il, not an allowed source, not fetched) said 24:00 - likely pre-amendment (תשפ"ד).

## Not covered by law / not found
- No general statutory minimum rest between workdays for MINORS was found outside the 14 h night-work-permit condition (YEL s.26). Absence in what was read; not confirmed by a source stating "none".
- No explicit ban on minors working on Jewish holidays (other than weekly rest) was found; only the 7 h cap on the eve of a holiday not worked. Kol Zchut Teen mentions only the weekly rest day.
- Adult holiday rest: Kol Zchut (KZ-REST) says employees are entitled to rest on their own religious holidays and may refuse to work; the statutory section was not retrieved this run (single source).
- Statute grants no pay premium for night work (search snippet from Kol Zchut, not fetched page) - pay premiums come from extension orders/collective agreements.
- Exact school-year daily hour limits for 16-18 beyond "not during school hours" not found.
- gov.il primary pages (youth-rights guide, overtime newsletter) blocked with HTTP 403; no gov.il confirmation obtained.

## Leads
- Official law text on Nevo / Knesset (main.knesset.gov.il) to confirm s.3 (45 h) and YEL s.24 wording (wikisource flags a transcription error).
- Text of the 2018 general overtime permit and its 2026 temporary-order amendment (gov.il / Reshumot Yalkut Hapirsumim 12.03.2026: https://www.gov.il/BlobFolder/generalpage/emergency_files_280226/he/sateofemergency_esvc120326.pdf).
- Extension order on 42-hour week (effective date; 01.04.2018 believed but UNVERIFIED this run).
- Kol Zchut "מגבלות על העסקה בשעות נוספות": https://www.kolzchut.org.il/he/מגבלות_על_העסקה_בשעות_נוספות
- Kol Zchut "העסקת נשים במשמרת לילה" (12 h rest rule source): https://www.kolzchut.org.il/he/העסקת_נשים_במשמרת_לילה
- Hospitality extension orders (hotel night shift 6:20) - gov.il PDF https://www.gov.il/BlobFolder/dynamiccollectorresultitem/extension-order-hotels-1995/he/extension-order-hotels-1995.pdf ; check whether a restaurant/café-specific extension order exists.
- Ministry of Labor youth guide https://www.gov.il/he/pages/youth-rights (403 to fetcher; try from browser).
