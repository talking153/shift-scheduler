---
status: draft
owner: Sally (UX) for shift-scheduler v1
sources:
  - ui-ux-pro-max (style DB, UX guidelines, google-fonts DB)
  - PRD _bmad-output/initiative-shift-scheduler-v1/prd-shift-scheduler-v1/
  - Arch spine AD-12 (i18n, logical CSS)
---

# Design system: shift-scheduler (MASTER)

The global source of truth for the UI. A page file under `pages/` overrides this file for that page only.

## 1. Direction: "the café back office"

The app should feel like the clipboard next to the espresso machine, not a corporate admin panel.
- Warm paper background, espresso-brown ink and one terracotta accent.
- Shifts look like **tickets** (an order-ticket shape with a notched edge), colored by time of day.
- Explanations ("why is Noa here?") read like a handwritten note on the ticket.

What makes it not a generic admin template:
- no sidebar of grey icons;
- no blue primary;
- no KPI cards;
- the week board is the home screen;
- warm neutrals instead of slate.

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

### Light (default)

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `--paper` | `#FBF7F0` | App background | n/a |
| `--surface` | `#FFFFFF` | Cards, tickets, sheets | n/a |
| `--ink` | `#2B2118` | Body text, icons | 14.75 on paper |
| `--muted` | `#6B5B4B` | Secondary text, captions | 6.10 on paper, 5.13 on the closing tint |
| `--border` | `#E5D9C6` | Hairlines, dividers (decorative only) | n/a |
| `--border-strong` | `#8C7A66` | Input borders, focusable outlines | 3.86 on paper (≥ 3:1 for UI) |
| `--primary` | `#B4431B` | Terracotta: main CTA, focus ring, selection | white on it 5.59; on paper 5.23 |
| `--primary-hover` | `#963615` | Hover/pressed | white on it 7.41 |
| `--success` | `#0F6E63` | Teal: published, rule satisfied | 5.73 on paper; white on it 6.12 |
| `--warning` | `#8A5A00` | Soft-rule hit, permit warning | 5.55 on paper |
| `--danger` | `#A11249` | Raspberry red (hue 337°): **actionable problems only** (hard-rule violation, unfilled slot, failed save) | 7.29 on paper; white on it 7.78 |
| `--lead` | `#6D3B7A` | Shift-lead marker | 7.69 on paper |
| `--shift-morning` | `#FCE7BE` | Morning ticket tint (honey) | ink 12.98 |
| `--shift-afternoon` | `#DDEBDC` | Afternoon ticket tint (sage) | ink 12.74 |
| `--shift-closing` | `#DFE4F3` | Evening/closing tint (dusk) | ink 12.40 |

### Dark

| Token | Hex | Contrast |
|---|---|---|
| `--paper` | `#1F1A15` | n/a |
| `--surface` | `#2A231C` | n/a |
| `--ink` | `#F3EBDF` | 14.59 on paper |
| `--muted` | `#BFAF9C` | 8.08 on paper, 7.25 on surface |
| `--primary` | `#F08A5D` | with `#1F1A15` text on it: 6.98 |
| `--danger` | `#F58AB0` | 7.52 on paper (dark text on it) |
| `--success` | `#3FB3A8` | 6.76 on paper |

Dark shift tints are solid, saturated darks: morning `#46381C`, afternoon `#22382A`, closing `#262E44`. Ink on them is 9.6–11.4, muted text 5.3–6.3 and the lead color 5.6–6.6. The first try (the light tints at 14% opacity) made the three tints look the same grey in the browser check. Raising the opacity would have pushed muted text below 4.5.

### Color rules

- **Red means "act on this", nothing else.** `--danger` is used only for problems the manager must fix: a hard-rule violation, an unfilled slot, a failed save. It is never decoration or a brand color, and a destructive button is not red at rest (ink outline; it turns red only inside the confirm step).
- **Primary and danger differ in hue, not only lightness.** Terracotta is hue 16°; danger is raspberry at hue 337° (39° apart, with a blue component that survives red-green color blindness). The first palette used `#B42318` (hue 4°): under simulated deuteranopia it was only ΔE2000 3.5 from terracotta and 0.7 from warning, i.e. indistinguishable.
- **Color-blindness check** (`node tools/cvd-check.cjs`): Machado et al. 2009 simulation at full severity, distance in CIEDE2000; the script fails if any danger pair drops below 9.5 in any view. Worst case per danger pair, light / dark: vs primary 16.5 / 20.2, vs warning 15.5 / 22.4, vs success 14.6 / 9.9, vs lead 14.0 / 10.1. For scale, ΔE2000 ≈ 2 is "just noticeable" and ≥ 10 reads as a different color.
- **Known limit:** terracotta (primary) and amber (warning) are close under simulation (light ΔE 3.4). Neither is an error color, but they must never be told apart by color alone: warning always has the triangle icon plus a text label and is never a filled button.

- **Never color alone.** Each shift tint goes with an icon and a label: morning = sunrise, afternoon = sun, closing = moon. Each state color goes with an icon and words.
- Components use semantic tokens only. No raw hex.

## 3. Typography

Fonts are self-hosted through `@fontsource-variable`, so there is no Google Fonts request (privacy, and offline dev).

| Role | Font | Why |
|---|---|---|
| Display / headings | **Rubik Variable** (wght 300–900) | Rounded terminals read friendly and warm. Full Hebrew and Latin. |
| Body / UI | **Heebo Variable** (wght 100–900) | A neutral Hebrew grotesque, very legible at 14–16 px, with matching Latin. |
| Numbers (hours, times) | Heebo with `font-variant-numeric: tabular-nums` | Times line up in columns. |

Scale (rem; base 16 px; line-height 1.5 body, 1.2 headings):

| Token | Size | Weight | Use |
|---|---|---|---|
| `--text-xs` | 0.75 | 500 | Ticket meta only, never body text |
| `--text-sm` | 0.875 | 400 | Captions, chips |
| `--text-base` | 1 | 400 | Body, inputs (16 px stops iOS zoom) |
| `--text-lg` | 1.125 | 500 | Ticket employee name |
| `--text-xl` | 1.375 | 600 Rubik | Section titles |
| `--text-2xl` | 1.75 | 700 Rubik | Page titles |
| `--text-3xl` | 2.5 | 800 Rubik | Demo landing headline only |

Hebrew has no capitals, so emphasis is weight, never letter-spacing or `uppercase`. Keep `letter-spacing: 0` for Hebrew.

## 4. Space, shape, elevation

- **Spacing**: a 4 px base. Tokens 1 = 4, 2 = 8, 3 = 12, 4 = 16, 6 = 24, 8 = 32, 12 = 48, 16 = 64. Density is standard (dial 6/10): a week board must fit 7 days × 3 shifts on a 1280 px screen without scrolling sideways.
- **Radius**: `--radius-sm` 6 px (chips, inputs), `--radius` 10 px (tickets, cards), `--radius-lg` 16 px (sheets, dialogs), `--radius-full` (avatars, toggles).
- **Ticket notch**: a 6 px semicircle cut on the inline-end edge through `mask`. It mirrors automatically because it uses logical properties. It is decorative, so it has no semantics.
- **Elevation**: flat by default. `--shadow-lift: 0 6px 16px rgb(43 33 24 / .18)` is used **only** while a ticket is being dragged.
- **Grain**: an optional 3% paper-noise SVG on `--paper` (≤ 2 KB inline). It is turned off under `prefers-reduced-transparency` and in forced-colors mode.

## 5. Motion (Motion library; dial 4/10)

| Moment | Duration | Easing | Notes |
|---|---|---|---|
| Hover/press feedback | 120 ms | ease-out | Color/scale 0.98 only |
| Ticket pick-up / drop | 180 ms / 220 ms | spring (stiffness 500, damping 32) | Lift shadow plus a 1.02 scale; the drop settles |
| Board re-flow after solve | 300 ms, stagger 20 ms per ticket | ease-out | Layout animation, transform only |
| "Improved" badge (hybrid solver) | 400 ms | ease-out | A single fade+slide. It never loops. |
| Sheet/dialog | 240 ms enter / 160 ms exit | ease-out / ease-in | Exit faster than enter |

- `prefers-reduced-motion`: every animation above becomes an instant change or a 1-frame opacity cross-fade. Drag still works.
- Never animate width or height. Never use `back.out` overshoot on the board (it is data).

## 6. Components (shadcn/ui base, restyled with the tokens above)

| Component | Spec |
|---|---|
| **ShiftTicket** | Tinted by time of day, with an icon and a time range (`08:00–14:00`, tabular). Assigned people are listed as name chips. The lead chip carries `--lead` and a crown-less "אחראי/ת" label. Empty slots show a dashed `--danger` outline with the text "חסר עובד/ת". Min height 72 px. The whole ticket is a drop target. |
| **NameChip** | Avatar initials plus a name; 44 px min touch height. It is draggable by pointer, and by keyboard (Space to lift, arrows to move, Space to drop, Esc to cancel). Its menu holds "העבר ל…" (move to…), the single-pointer alternative required by WCAG 2.5.7. |
| **WhyNote** | Opens from an ⓘ button on the chip. It lists the explanation codes as plain sentences ("ביקשה משמרות צהריים"). Each legal line carries its citation, rendered from the rule set (section 8a). Text comes from i18n keys plus parameters, never stored strings (AD-5). |
| **RuleBadge** | A pill with an icon and a label: `hard` (danger), `soft` (warning), `ok` (success). Used in the validation panel. |
| **AvailabilityDay** (employee mobile) | A full-width row per day. A 3-state segmented control: יכול/ה · מעדיפ/ה · לא יכול/ה (can · prefers · can't). Each segment is ≥ 44 px, and the state is shown by icon plus text. |
| **SolveButton** | Primary terracotta: "שבץ אוטומטית" (auto-schedule). While running it shows a progress line plus the phase label "טיוטה ראשונה…" (first draft…), then "משפר…" (improving…). It never blocks the board. |
| **PermitBanner** | A warning-toned, dismissible-per-session banner with a citation, shown when `operatesOnWeeklyRestDay` is on. The text says the permit scope is unverified. |
| **DemoRibbon** | A thin top strip: "דמו: הנתונים נמחקים אחרי 24 שעות" (demo: data is deleted after 24 hours), plus a reset link. |

Buttons: primary (terracotta, filled), secondary (ink outline 1.5 px `--border-strong`), ghost (text only). Min 44 × 44 px. Visible focus ring: 2 px `--primary`, offset 2 px. Never remove it.

Icons: lucide-react only, stroke 1.75, size 20. Directional icons (arrows, chevrons, "next week") get `rtl:-scale-x-100`. Clocks, checkmarks and the media "play" icon are not mirrored.

## 7. States

| State | Treatment |
|---|---|
| Empty week | An illustrated empty clipboard (inline SVG, ink line art), with "עוד אין סידור לשבוע הזה" (no schedule for this week yet) and the primary SolveButton. A secondary link: "הוסף משמרות ידנית" (add shifts by hand). |
| Loading data | Ticket-shaped skeletons in the real grid positions, so nothing shifts (CLS 0). A shimmer only when motion is allowed. |
| Solving | The board stays interactive. A progress line under the toolbar. An `aria-live="polite"` region announces "טיוטה מוכנה" (draft ready), then "נמצא סידור משופר" (an improved schedule was found). |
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
- Blue/slate default palettes; glassmorphism; neon.
- Emoji as icons.
- Color-only state.
- Toast-only errors.
- Physical CSS directions.
- `uppercase`/letter-spacing on Hebrew.
- Animating layout properties.
- Carousels.
- Stock photos of baristas.
