# Legal-verification backlog

Rule-set values (`packages/shared/rules/il-v1.json`) whose legal basis is not yet confirmed against the official law
text (Nevo / Knesset / the Ministry of Labor). Each one is enforced with the default the project owner approved and shown in the app as
"default, not legal advice". The research behind them:
[labor-law research](../_bmad-output/research-israeli-labor-law-scheduling-defaults/research-israeli-labor-law-scheduling-defaults.md).

| Rule | What is enforced (default) | Confidence | Open question | Decided |
|---|---|---|---|---|
| **A4** eve of the weekly rest day | Adults ≤ 7 h on the Friday, as a **hard cap** | unverified | Is 7 h a hard cap, or only the regular-hours threshold after which overtime pay applies (HWR s.2, s.16)? If only a threshold, the engine is stricter than the law; it would then become a soft cost or an overtime warning. Also: does it apply to adults whose weekly rest is not Shabbat (permit businesses)? | Project owner 2026-12-05 (confirmed): enforce on Friday for adults, flagged "unverified: hard cap vs. regular-hours threshold"; verify |
| **A2P** work on the weekly rest day | Warning when the business operates on Shabbat; pay ≥ 150% | unverified | Which ministerial permit a café holds and what it covers (HWR s.9, s.12) | Project owner 2026-12-04 |
| **A6** daily maximum | Adults ≤ 12 h/day incl. overtime | single-source | Confirm against the law text | — |
| **A7** weekly overtime | Adults ≤ 16 h overtime/week | single-source | Confirm against the law text | — |
| **A9** normal week | 42 h | single-source | Confirm against the law text | — |
| **Y5** minors' night (16–18) | 22:00–08:00 (stricter of two readings) | disputed | 22:00–06:00 vs 22:00–08:00 | Project owner 2026-12-03 (OQ-2) |
| **Y10** minors' rest between days | 8 h | unverified | Verify in the Youth Employment Law (14 h exists only as a night-permit condition, s.26) | — |
| **Y11** minors and the rest day | No work on the weekly rest day and holidays | single-source | Only the Education Ministry leaflet so far | — |
| **Y12** compulsory education flag | Per-employee flag, default on for 16–18 → night window 20:00–08:00 | unverified | Confirm the definition of "subject to compulsory education" | Project owner 2026-12-03 (OQ-2) |

When an item is verified: update the rule's `confidence`, `sources` and `note`, adjust the value or kind if the law
differs, run the legal-strings and engine tests, and move the row to a "Verified" section with the source.
