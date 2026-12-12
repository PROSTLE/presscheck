# Development log of the engine (before the freeze in docs/PREREG.md)

Dates in IST, 12 Dec 2026. Everything here was done on the three development screens (`sign-in`, `pricing`, `settings`).

## Clean builds, first run
All three clean builds were captured and compared on the first run. **0 findings on each, before any tuning.**
The HTML was written by hand from the spec numbers, with its own structure: margins instead of gaps on sign-in, extra wrappers, borders compensated with padding.

## Hand-picked injections used during development (11)
| # | Screen | CSS injected |
|---|---|---|
| 1 | sign-in | `.card{padding-top:35px}` |
| 2 | sign-in | `.title{color:#2c3e66}` |
| 3 | sign-in | `.title{font-size:22px}` |
| 4 | sign-in | `.subtitle{margin-top:4px}` |
| 5 | sign-in | `.options a{font-weight:600}` |
| 6 | sign-in | `hr{display:none}` |
| 7 | pricing | `.plan.popular .badge{border-radius:4px}` |
| 8 | pricing | `[data-testid=plan-scale] ul{gap:12px}` |
| 9 | pricing | `.btn.primary{background:#1d7afc}` |
| 10 | settings | `.row-desc{margin-top:6px}` |
| 11 | settings | `.actions{gap:16px}` |

## Engine changes these runs caused (all in the engine, none in the sample HTML)
1. **The page's bottom edge was a false finding** whenever the viewport height differed from the design frame height. Page-bottom and page-right insets are no longer relations.
2. **Token suggestions mixed families.** A 24px font size was suggested as `var(--ds-space-300)`. Suggestions now prefer the right token family; a number with no family match gets no token.
3. **Line-box tops were 0.5 px high.** Chrome puts floor(half-leading) above the glyph box; probe in `line-box-probe.txt`. The capture now does the same, and the alignment offset went from −0.5 to 0.0 px on all screens.
4. **Neighbour-only relations caused cascades.** A toggle centred in a row that grew was reported as its own spacing problem. Relations now follow the Figma layout tree. Unpainted auto-layout frames become groups measured by the union of their matched children, and alignment relations follow the frame's counter-axis alignment.
5. **Edge validity has to come from the design side.** A centred, fixed-width text was measured by its left edge on the build.
6. **Absolutely positioned frames reported flow shifts.** Children of absolute (non-auto-layout) frames are now related to their nearest neighbour above instead of to the frame top, so content that flows down is reported once.
7. **Group relations explained by an inner relation** (e.g. a right-aligned button group moving because the inner gap changed) are now marked as consequences.

After these changes, each of the 11 injections produced exactly its root-cause finding(s), with knock-on effects marked as consequences.

## 12 Dec 2026: UI build, live workspace, tamper lab, engine v4
- **The tamper lab exposed a root-cause weakness.** It plants three mistakes at once in the live page.
  - With engine v3, an unseeded run of 36 rounds caught 104 of 108 as root causes.
  - All 4 misses were real mistakes filed as knock-ons of another change on the same element: a padding change under a font-size change, a text change or a weight change, and a gap next to a removed element.
  - The sample's first build showed it too: "Top padding of Card" was filed under the title's font weight.
- **Engine v4 changed only `markConsequences`** (see `docs/PREREG-v4.md`).
  - The full benchmark is unchanged (`benchmark-v4.txt` = v3).
  - The seeded lab run caught 179 of 180 (`lab-mystery.txt`).
- **A lab bug was fixed before any measurement was saved.** "Plant" read base values from the already-sabotaged page; it now resets the page first.
