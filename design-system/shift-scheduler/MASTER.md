---
status: v2 ("the pass"), implemented; the first version's look is kept only in ./mockups
owner: Sally (UX) for shift-scheduler v1
sources:
  - ui-ux-pro-max (style DB, UX guidelines, google-fonts DB)
  - PRD _bmad-output/initiative-shift-scheduler-v1/prd-shift-scheduler-v1/
  - Arch spine AD-12 (i18n, logical CSS)
---

# Design system: shift-scheduler (MASTER)

The global source of truth for the UI. A page file under `pages/` overrides this file for that page only.

## 1. Direction: "the pass"

The café back office, seen from the kitchen side: the counter where order tickets hang from a rail.
- A warm steel counter, one dark **rail**, white order **tickets** with a torn edge, black print.
- One accent: the yellow **marker**. It means "look here": today, and what the solver changed. Nothing else is yellow.
- Each day is one ticket. A shift is a section of it, a person is one line. The week reads as seven slips, not as 100 cards.
- The rail is the status line: draft, improving, improved, saved, published.

What makes it not a generic admin template:
- no sidebar of grey icons, no KPI cards, no blue primary;
- the week board is the home screen;
- the one loud element is the rail with its result; everything around it is quiet.

**Where each part came from (honesty note).**
- Taken from ui-ux-pro-max:
  - the style family **Flat design + micro-interactions**: low performance cost, low accessibility risk, `rtl_level: partial`, so each component must be checked mirrored;
  - the UX rules quoted in section 9;
  - the Hebrew font candidates.
- Rejected from its automatic `--design-system` output:
  - "Liquid Glass" (Apple chrome; a blur cost on low-end phones);
  - Playfair/Karla and Calistoga/Inter (no Hebrew glyphs);
  - the generic blue SaaS palette, which is exactly the "admin template" look the brief rules out;
  - the testimonial landing pattern (no real testimonials exist).
- The palette and type scale below are authored. Every contrast value was computed (WCAG 2.x formula), not estimated.

## 2. Color tokens

Values are in [tokens.css](tokens.css). Contrast is computed (WCAG 2.x formula).

| Token | Light | Dark | Use | Contrast on paper, light / dark |
|---|---|---|---|---|
| `--paper` | `#DAD9D3` | `#1A1B19` | The counter (app background) | n/a |
| `--surface` | `#FFFFFF` | `#292B27` | Tickets, slips, sheets | n/a |
| `--past` | `#F1F0EB` | `#222421` | Tickets of days that are over | n/a |
| `--ink` | `#161917` | `#F3F1EA` | Print, icons, filled buttons, focus ring | 12.52 / 15.30 |
| `--muted` | `#4C504D` | `#BDBBB1` | Secondary text | 5.80 / 8.98 |
| `--faint` | `#696C67` | `#9C9B91` | People who did not change, only in "only changes" (always on a ticket) | on the past ticket 4.67 / 5.60 |
| `--border-strong` | `#74766F` | `#8B8D83` | Input borders | 3.25 / 5.13 (3:1 for UI) |
| `--rail` | `#20282B` | `#0B0D0D` | The rail | white on it 15.00 (light) |
| `--marker` | `#FFE338` | `#FFE338` | The marker, always with `--on-marker` ink | ink on it 13.75 |
| `--mark` | `#FFE338` | `#675900` | The stroke behind a changed name | ink on it 13.75 / 6.18 |
| `--success` | `#0B6156` | `#56C4BC` | Rule satisfied, sent, a place that works | 5.19 / 8.25 |
| `--warning` | `#7A4E00` | `#E4B758` | Permit notice, exception kept by the manager | 5.09 / 9.23 |
| `--danger` | `#A11249` | `#F58AB0` | **Actionable problems only** | 5.50 / 7.53 |
| `--role-lead` | `#161917` | `#F3F1EA` | Shift lead (star, bold name) | 12.52 / 15.30 |
| `--role-barista` | `#87470F` | `#E7A96F` | Barista (cup) | 5.05 / 8.48 |
| `--role-waiter` | `#1B5C9E` | `#93BFF2` | Server (cloche) | 4.83 / 9.03 |
| `--role-cook` | `#56620B` | `#C2CD66` | Cook (hat) | 4.72 / 10.06 |
| `--role-dish` | `#1F6266` | `#72CBCE` | Dishwasher (drop) | 4.95 / 9.18 |

### Color rules

- **Red means "act on this", nothing else.** `--danger` is used only for problems the manager must fix: a hard-rule violation, an unfilled slot, a failed save. It is never decoration or a brand color, and a destructive button is not red at rest (ink outline; it turns red only inside the confirm step).
- **Color-blindness check** (`node design-system/shift-scheduler/tools/cvd-check.cjs`): Machado et al. 2009 simulation at full severity, distance in CIEDE2000; the script fails if any danger pair drops below 9.5 in any view. Worst case against danger, light / dark: ink 14.5 / 15.0, warning 13.5 / 22.8, success 12.4 / 10.2, barista 12.8 / 19.3, server 19.7 / 13.5, cook 12.0 / 21.8, dishwasher 10.0 / 10.7. For scale, ΔE2000 ≈ 2 is "just noticeable" and ≥ 10 reads as a different color.
- **Known limit:** barista, cook and warning are nearly the same color under simulation (light ΔE about 1). So a role is never told by color: it has its own icon shape, its name for screen readers and as a tooltip, and a legend under the board. A warning always has the triangle and words.
- **Never color alone.** The time of day is an icon and a label: morning = sunrise, afternoon = sun, closing = moon. Each state color goes with an icon and words.
- Components use semantic tokens only. No raw hex.

## 3. Typography

Fonts are self-hosted through `@fontsource-variable`, so there is no Google Fonts request (privacy, and offline dev).

| Role | Font | Why |
|---|---|---|
| Everything | **Heebo Variable** (wght 100–900) | One family. A neutral Hebrew grotesque, legible at 14–16 px, with matching Latin. Headings are the same face at 800–900, like the bold print on a ticket. |
| Numbers (hours, times) | Heebo with `font-variant-numeric: tabular-nums` | Times line up in columns. |

Scale (rem; base 16 px; line-height 1.5 body, 1.2 headings):

| Token | Size | Weight | Use |
|---|---|---|---|
| `--text-xs` | 0.75 | 500 | Ticket meta only, never body text |
| `--text-sm` | 0.875 | 400 | Captions, chips |
| `--text-base` | 1 | 400 | Body, inputs (16 px stops iOS zoom) |
| `--text-lg` | 1.125 | 500 | Ticket employee name |
| `--text-xl` | 1.375 | 700 | Section titles |
| `--text-2xl` | 1.75 | 800 | Page titles |
| `--text-3xl` | 2.5 | 900 | Demo landing headline only |

Hebrew has no capitals, so emphasis is weight, never letter-spacing or `uppercase`. Keep `letter-spacing: 0` for Hebrew.

## 4. Space, shape, elevation

- **Spacing**: a 4 px base. Tokens 1 = 4, 2 = 8, 3 = 12, 4 = 16, 6 = 24, 8 = 32, 12 = 48, 16 = 64. Density is standard (dial 6/10): a week board must fit 7 days × 3 shifts on a 1280 px screen without scrolling sideways.
- **Radius**: `--radius-sm` 4 px (slips, inputs), `--radius` 6 px (buttons), `--radius-lg` 8 px (dialogs). Tickets have square corners: they are paper.
- **Torn edge**: the bottom of a ticket, drawn with `mask`. Decorative, no semantics.
- **Elevation**: flat. `--shadow-lift`, a hard offset shadow, is used **only** for something lifted off the counter: a dragged name, a note, a dialog.

## 5. Motion (Motion library; dial 4/10)

| Moment | Duration | Easing | Notes |
|---|---|---|---|
| Hover/press feedback | 120 ms | ease-out | Color only |
| Drop | 220 ms | ease-out | The name settles in its place |
| Changed names after a solve | 3.4 s per name, once | ease-out | A marker stroke is drawn through each name, day after day, then settles to a thin line. It never repeats: not after a filter, an edit or a reload. |
| The result on the rail | 400 ms | ease-out | A single fade |
| Sheet/dialog | 240 ms enter / 160 ms exit | ease-out / ease-in | Exit faster than enter |

- `prefers-reduced-motion`: every animation above becomes an instant change or a 1-frame opacity cross-fade. Drag still works.
- Never animate width or height. Never use `back.out` overshoot on the board (it is data).

## 6. Components (shadcn/ui base, restyled with the tokens above)

| Component | Spec |
|---|---|
| **Day ticket** | One per day, hanging from the rail. Today is wider and its name is marked. Past days are a shade darker. Below 700 px the days are a sideways strip with day buttons above it; it opens on today and follows keyboard focus. |
| **Shift** | A section of the ticket: icon, label, hours. The whole section is a drop target. |
| **Name** | One line: role sign, name, role in words where the day is wide enough. The whole line is the control: click or Enter = why this person, drag or Space = move. The grip, ⓘ and ⋯ appear on hover and focus; on touch they are always there and a line is 44 px high. The ⋯ menu holds "move to…", the single-pointer alternative required by WCAG 2.5.7. |
| **Drop targets** | While a name is lifted, places that work have a solid green outline and a swap sign, places that need a confirmation a dashed amber one, the rest fades. The answers come from the same rule check as the drop itself. |
| **Changed name** | After a solve: a thin marker line, and who was there before. "Only changes" quiets everyone else; "Clear" removes the marks. |
| **Result** | On the rail: first what a person would say (who was missing and is now filled), then roles filled and number of changes. Points and the full before/after table are in "Details". A claim about requests or fairness appears only when that number improved. |
| **WhyNote** | Opens from the name, as a note next to it; a bottom sheet on a phone. It lists the explanation codes as plain sentences. Each legal line carries its citation, rendered from the rule set (section 8a). |
| **AvailabilityDay** (employee mobile) | A 3-state segmented control per shift: can, prefers, can't. Each segment is ≥ 44 px, and the choice is shown by a check mark and fill. |
| **Toolbar** | One row: café, week, roles filled, links, solve, publish, ⋯ (help, theme, reset the demo, and the links when the row is tight). |
| **Rest-day notice** | One line with a warning sign; opens to the full text and its citation. |

Buttons: primary (ink, filled; one per screen area), secondary (2 px ink outline), quiet (text only). Min 44 × 44 px. Visible focus ring in ink. Never remove it.

Icons: inline SVG in `apps/web/src/board/icons.tsx`; role signs are filled shapes, everything else is a line icon. Directional icons (arrows, chevrons, "next week") get `rtl:-scale-x-100`. Clocks, checkmarks and the media "play" icon are not mirrored.

## 7. States

| State | Treatment |
|---|---|
| Empty week | A blank ticket on the rail: "no schedule for this week yet", how many employees already sent their availability, the solve button, and "fill shifts by hand". |
| By hand | Every open place is a quiet dashed "+ Add: role". It turns into a problem (danger outline, "Missing") only once half of the week is filled. |
| Loading data | Ticket-shaped skeletons in the real grid positions, so nothing shifts (CLS 0). A shimmer only when motion is allowed. |
| Solving | The board stays on screen. The rail shows the steps draft, improving, improved, and a marker line runs under it. An `aria-live="polite"` region announces the draft and the result. |
| Draft was already best | The rail says so. No marks, no "changes" controls. |
| Exception kept by the manager | The shift has an amber outline and "Exception", the name has a triangle, the rule check lists it. |
| Error (network/API) | An inline card at the top of the region it affects (not a toast-only message): what happened, what was kept, and a retry button. |
| Validation failure | The ticket gets a danger outline plus a RuleBadge. The validation panel lists every violation with a "קפוץ למשמרת" (jump to shift) link. Publishing is disabled, and the reason is shown next to the button. |
| Offline (employee link) | A banner says the answers are saved locally and will be sent when back online. |

## 8. RTL / i18n rules

- `<html dir>` and `lang` follow the locale (he = rtl, en = ltr). Use logical properties only (`ms-*`, `me-*`, `ps-*`, `start-*`, `text-start`). Physical `left`/`right` are banned by lint.
- The week runs **Sunday → Saturday** in both locales, starting from the inline-start edge. In Hebrew, Sunday is the right-most column.
- Times and numbers stay LTR inside RTL text: wrap them in `<bdi>` or use `unicode-bidi: isolate` (`08:00–14:00` must not flip).
- Gendered Hebrew: use slash forms (עובד/ת) in UI copy until the employee's form is known, and then the employee's own form.
- Dates use `Intl.DateTimeFormat('he-IL')`, with day names from the locale and no hard-coded strings.

## 8a. Legal copy

- Every UI string that states or implies a labor rule lives under the `law` namespace and names its rule id(s) in [the rule set](../../packages/shared/rules/il-v1.json). `*` is for statements about the whole set ("no violations", the disclaimer).
- The citation under it is rendered from the rule set: **rule id · confidence (verified / single source / unverified / disputed) · source label with link**. A law section number is never typed into copy. The section references in the research come from community transcriptions and are not verified, so they stay in the data (`lawRef`) and out of the UI.
- Age bands use the right rule: a 16–17-year-old with the compulsory-education flag ON gets Y12 (night 20:00–08:00, unverified); with the flag OFF, Y5 (22:00–08:00, disputed); under 16, Y4.
- Enforced by `tests/ui-legal-strings.test.mjs`: rule ids exist; no legal wording outside `law`; no section numbers; no legal text typed into pages; Dana's night rule is Y12 at 20:00.
- A disclaimer ("defaults based on public sources, not legal advice") is visible on every page that shows a legal line.

## 9. Accessibility (WCAG 2.2 AA): non-negotiables

From the ui-ux-pro-max UX guidelines:
- "Dragging Movements" (2.5.7): every drag has a single-pointer alternative (the "העבר ל…" menu) and full keyboard operation.
- "Keyboard Navigation": tab order follows the visual order, including in RTL.
- Contrast: 4.5:1 for text, 3:1 for UI. The table in section 2 is computed.
- Touch targets are ≥ 44 × 44 px. Errors appear next to the field and in a summary.
- Screen readers: a ticket reads as "בוקר, יום ראשון 08:00 עד 14:00, משובצים: נועה (אחראית), דנה. חסר: 1" (morning, Sunday 08:00 to 14:00; assigned: Noa (lead), Dana; missing: 1).

## 10. Anti-patterns (banned)

- A left-nav of grey icons plus KPI cards (the admin-template look).
- Blue/slate default palettes; yellow for anything but the marker; glassmorphism; neon.
- Emoji as icons.
- Color-only state.
- Toast-only errors.
- Physical CSS directions.
- `uppercase`/letter-spacing on Hebrew.
- Animating layout properties.
- Carousels.
- Stock photos of baristas.
